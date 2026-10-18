package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"html/template"
	"io"
	"net/http"
	"strings"

	"cloud.google.com/go/storage"
	"github.com/go-chi/chi/v5"

	"github.com/hackutd/harp/internal/slug"
	"github.com/hackutd/harp/internal/store"
)

// An accepted hacker can share their ticket on LinkedIn. The portal snapshots
// the printed ticket and uploads it, and /t/{applicationID} is the public link
// they post: LinkedIn's crawler reads its Open Graph tags (it runs no JS, so
// the SPA can't serve them) and people who click through land on the portal's
// /ticket/{applicationID} page, which shows the ticket and links to apply.
// One image per application, overwritten on every share, so no row records it.

type ShareTicketUploadURLResponse struct {
	UploadURL string `json:"upload_url"`
	ShareURL  string `json:"share_url"`
}

func shareTicketObjectPath(hackathonName, applicationID string) string {
	return fmt.Sprintf("hackathons/%s/share-tickets/%s.jpg", slug.Hackathon(hackathonName), applicationID)
}

func isShareTicketObjectPath(objectPath string) bool {
	return strings.HasPrefix(objectPath, hackathonStorageRootPrefix) &&
		strings.Contains(objectPath, "/share-tickets/")
}

func (app *application) shareTicketURL(applicationID string) string {
	return strings.TrimRight(app.config.frontendURL, "/") + "/t/" + applicationID
}

// hackerName is the first and last name from the application, or "" when
// neither was given.
func hackerName(a *store.Application) string {
	var r map[string]any
	_ = json.Unmarshal(a.Responses, &r)
	var parts []string
	for _, key := range []string{"first_name", "last_name"} {
		if v, ok := r[key].(string); ok && strings.TrimSpace(v) != "" {
			parts = append(parts, strings.TrimSpace(v))
		}
	}
	return strings.Join(parts, " ")
}

// sharedTicketApplication returns the application behind a public ticket
// link, or store.ErrNotFound unless the hacker can see an acceptance.
func (app *application) sharedTicketApplication(ctx context.Context, id string) (*store.Application, error) {
	if Validate.Var(id, "uuid") != nil {
		return nil, store.ErrNotFound
	}
	a, err := app.store.Application.GetByID(ctx, id)
	if err != nil {
		return nil, err
	}
	if _, err := app.showHackerDecision(ctx, a); err != nil {
		return nil, err
	}
	if a.Status != store.StatusAccepted {
		return nil, store.ErrNotFound
	}
	return a, nil
}

// generateShareTicketUploadURLHandler returns a signed upload URL for the
// caller's ticket snapshot and the public link to share.
//
//	@Summary		Get ticket share upload URL
//	@Description	For an accepted hacker: a signed GCS URL to upload the ticket snapshot (image/jpeg) and the public share_url whose link preview shows it. Each upload replaces the last.
//	@Tags			hackers
//	@Produce		json
//	@Success		200	{object}	ShareTicketUploadURLResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Failure		503	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/applications/me/ticket-upload-url [post]
func (app *application) generateShareTicketUploadURLHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}
	if app.gcsClient == nil {
		writeJSONError(w, http.StatusServiceUnavailable, "ticket sharing is not configured")
		return
	}

	a, err := app.store.Application.GetByUserID(r.Context(), user.ID)
	if err != nil && !errors.Is(err, store.ErrNotFound) {
		app.internalServerError(w, r, err)
		return
	}
	if a != nil {
		if _, err := app.showHackerDecision(r.Context(), a); err != nil {
			app.internalServerError(w, r, err)
			return
		}
	}
	if a == nil || a.Status != store.StatusAccepted {
		app.forbiddenResponse(w, r, errors.New("only an accepted hacker can share a ticket"))
		return
	}

	hackathonName, err := app.store.Settings.GetHackathonName(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	uploadURL, err := app.gcsClient.GenerateImageUploadURL(r.Context(), shareTicketObjectPath(hackathonName, a.ID), "image/jpeg")
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, ShareTicketUploadURLResponse{
		UploadURL: uploadURL,
		ShareURL:  app.shareTicketURL(a.ID),
	}); err != nil {
		app.internalServerError(w, r, err)
	}
}

var shareTicketPage = template.Must(template.New("ticket").Parse(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>{{.Title}}</title>
<meta property="og:type" content="website">
<meta property="og:site_name" content="{{.Hackathon}}">
<meta property="og:title" content="{{.Title}}">
<meta property="og:description" content="See you at {{.Hackathon}}.">
<meta property="og:url" content="{{.URL}}">
<meta property="og:image" content="{{.URL}}/ticket.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="628">
<meta name="twitter:card" content="summary_large_image">
<meta http-equiv="refresh" content="0; url={{.Landing}}">
</head>
<body><a href="{{.Landing}}">Continue to {{.Hackathon}}</a></body>
</html>
`))

// shareTicketPageHandler serves the link preview for a shared ticket. Dead
// links (unknown, or no longer accepted) go to the portal instead of a 404.
func (app *application) shareTicketPageHandler(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), store.QueryTimeoutDuration)
	defer cancel()

	a, err := app.sharedTicketApplication(ctx, chi.URLParam(r, "applicationID"))
	if errors.Is(err, store.ErrNotFound) {
		http.Redirect(w, r, "/", http.StatusFound)
		return
	}
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	hackathonName, err := app.store.Settings.GetHackathonName(ctx)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	name := hackerName(a)
	if name == "" {
		name = "A hacker"
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	if err := shareTicketPage.Execute(w, map[string]string{
		"Title":     name + " is going to " + hackathonName,
		"Hackathon": hackathonName,
		"URL":       app.shareTicketURL(a.ID),
		"Landing":   "/ticket/" + a.ID,
	}); err != nil {
		app.requestLogger(r).Warnw("failed to write ticket share page", "error", err)
	}
}

type SharedTicketResponse struct {
	FirstName string  `json:"first_name"`
	Name      string  `json:"name"`
	StartDate *string `json:"start_date"`
	EndDate   *string `json:"end_date"`
}

// getSharedTicketHandler returns what the public ticket page shows: the name
// printed on the ticket (already public in the link preview) and the dates.
//
//	@Summary		Get a shared ticket
//	@Description	For the public ticket page a shared link lands on. Unauthenticated; 404 unless the application's released decision is accepted.
//	@Tags			public
//	@Produce		json
//	@Param			applicationID	path		string	true	"Application ID"
//	@Success		200				{object}	SharedTicketResponse
//	@Failure		404				{object}	object{error=string}
//	@Failure		500				{object}	object{error=string}
//	@Router			/tickets/{applicationID} [get]
func (app *application) getSharedTicketHandler(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), store.QueryTimeoutDuration)
	defer cancel()

	a, err := app.sharedTicketApplication(ctx, chi.URLParam(r, "applicationID"))
	if errors.Is(err, store.ErrNotFound) {
		app.notFoundResponse(w, r, err)
		return
	}
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	dateRange, err := app.store.Settings.GetHackathonDateRange(ctx)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	var responses map[string]any
	_ = json.Unmarshal(a.Responses, &responses)
	firstName, _ := responses["first_name"].(string)
	firstName = strings.TrimSpace(firstName)
	if firstName == "" {
		firstName = "A hacker"
	}
	name := hackerName(a)
	if name == "" {
		name = "Hacker"
	}
	if err := app.jsonResponse(w, http.StatusOK, SharedTicketResponse{
		FirstName: firstName,
		Name:      name,
		StartDate: dateRange.StartDate,
		EndDate:   dateRange.EndDate,
	}); err != nil {
		app.internalServerError(w, r, err)
	}
}

var jpegMagic = []byte{0xFF, 0xD8, 0xFF}

// shareTicketImageHandler streams the ticket snapshot the hacker uploaded.
func (app *application) shareTicketImageHandler(w http.ResponseWriter, r *http.Request) {
	if app.gcsClient == nil {
		http.NotFound(w, r)
		return
	}
	a, err := app.sharedTicketApplication(r.Context(), chi.URLParam(r, "applicationID"))
	if errors.Is(err, store.ErrNotFound) {
		http.NotFound(w, r)
		return
	}
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	hackathonName, err := app.store.Settings.GetHackathonName(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	obj, err := app.gcsClient.OpenObject(r.Context(), shareTicketObjectPath(hackathonName, a.ID))
	if errors.Is(err, storage.ErrObjectNotExist) {
		http.NotFound(w, r)
		return
	}
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	defer obj.Close()

	// The hacker controls these bytes (the signed PUT only fixes the declared
	// type and size), so refuse anything that isn't a JPEG and stop browsers
	// sniffing it into a document on our origin.
	body := bufio.NewReader(obj)
	if magic, err := body.Peek(len(jpegMagic)); err != nil || !bytes.Equal(magic, jpegMagic) {
		http.NotFound(w, r)
		return
	}

	w.Header().Set("Content-Type", "image/jpeg")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
	// Short, since sharing again replaces the image under the same URL.
	w.Header().Set("Cache-Control", "public, max-age=300")
	if _, err := io.Copy(w, body); err != nil {
		app.requestLogger(r).Warnw("failed to stream ticket image", "error", err)
	}
}
