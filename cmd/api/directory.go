package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/hackutd/harp/internal/store"
)

// The directory lists every hacker with a confirmed RSVP (or a promoted
// walk-in) so they can find each other before the event. Discord and the
// "How to reach you" contacts only show once both sides have connected.
// Admins browse it read-only.

const (
	// directoryMaxPendingRequests caps a hacker's unanswered connect requests.
	directoryMaxPendingRequests = 50
	directoryPushTimeout        = 30 * time.Second
	// directoryPushTTL: a connect request is still worth delivering a day late.
	directoryPushTTL = 24 * time.Hour
)

type DirectoryStatusResponse struct {
	// Access shows the Directory tab: a member, or an admin previewing it.
	Access bool `json:"access"`
	// Preview is the read-only admin view: no profile, no connecting.
	Preview         bool `json:"preview"`
	Welcomed        bool `json:"welcomed"`
	PendingRequests int  `json:"pending_requests"`
}

type DirectoryMemberResponse struct {
	store.DirectoryMember
	PhotoURL *string `json:"photo_url"`
}

type DirectoryListResponse struct {
	Members []DirectoryMemberResponse `json:"members"`
}

type DirectoryMeResponse struct {
	Member        DirectoryMemberResponse `json:"member"`
	DiscordLocked bool                    `json:"discord_locked"`
	Hidden        bool                    `json:"hidden"`
}

type UpdateDirectoryProfilePayload struct {
	DisplayName        string               `json:"display_name" validate:"required,max=40"`
	Pronouns           string               `json:"pronouns" validate:"max=30"`
	IcebreakerQuestion string               `json:"icebreaker_question" validate:"max=60"`
	IcebreakerAnswer   string               `json:"icebreaker_answer" validate:"max=280"`
	Skills             []string             `json:"skills" validate:"max=3,dive,max=40"`
	Interests          []string             `json:"interests" validate:"max=5,dive,max=40"`
	Pace               *store.DirectoryPace `json:"pace" validate:"omitempty,oneof=vibing steady locked_in no_sleep"`
	// TeammatesWanted is 0-3: teams are capped at 4 hackers.
	TeammatesWanted *int                     `json:"teammates_wanted" validate:"omitempty,min=0,max=3"`
	Contacts        []store.DirectoryContact `json:"contacts" validate:"max=6,dive"`
	// DiscordUsername is only accepted from hackers without an RSVP Discord.
	DiscordUsername *string `json:"discord_username" validate:"omitempty,max=40"`
}

type DirectoryConnectPayload struct {
	Note string `json:"note" validate:"max=200"`
}

type DirectoryHiddenPayload struct {
	Hidden bool `json:"hidden"`
}

func isDirectoryPreviewer(user *store.User) bool {
	return roleLevel[user.Role] >= roleLevel[store.RoleAdmin]
}

// DirectoryAccessMiddleware admits directory members, and admins when
// allowPreview. Everyone else gets 403.
func (app *application) DirectoryAccessMiddleware(allowPreview bool) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			user := getUserFromContext(r.Context())
			if user == nil {
				app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
				return
			}
			if isDirectoryPreviewer(user) {
				if allowPreview {
					next.ServeHTTP(w, r)
					return
				}
				app.forbiddenResponse(w, r, errors.New("the directory is read-only for organizers"))
				return
			}
			if user.Role != store.RoleHacker {
				app.forbiddenResponse(w, r, errors.New("directory is for hackers"))
				return
			}
			status, err := app.store.Directory.GetStatus(r.Context(), user.ID)
			if err != nil {
				app.internalServerError(w, r, err)
				return
			}
			if !status.Member {
				app.forbiddenResponse(w, r, errors.New("the directory opens once you RSVP"))
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// directoryPhotoURL is the picture for a member card. An uploaded photo goes
// through the directory redirect, versioned so a new photo isn't cached; a
// Google picture is already a public URL.
func directoryPhotoURL(m *store.DirectoryMember) *string {
	if m.PhotoPath != nil && *m.PhotoPath != "" {
		sum := sha256.Sum256([]byte(*m.PhotoPath))
		url := fmt.Sprintf("/v1/directory/%s/photo?v=%s", m.UserID, hex.EncodeToString(sum[:6]))
		return &url
	}
	if m.ProfilePictureURL != nil && *m.ProfilePictureURL != "" {
		return m.ProfilePictureURL
	}
	return nil
}

func newDirectoryMemberResponse(m *store.DirectoryMember) DirectoryMemberResponse {
	return DirectoryMemberResponse{DirectoryMember: *m, PhotoURL: directoryPhotoURL(m)}
}

// directoryName is how a member is named to others.
func directoryName(m *store.DirectoryMember) string {
	if m.DisplayName != nil && *m.DisplayName != "" {
		return *m.DisplayName
	}
	if m.FirstName != nil && *m.FirstName != "" {
		return *m.FirstName
	}
	return "A hacker"
}

// getDirectoryStatusHandler tells the portal whether to show the Directory.
//
//	@Summary		Get directory status
//	@Description	Whether the caller can open the directory (a confirmed RSVP, a promoted walk-in, or an admin preview), whether they've seen the welcome, and how many connect requests are waiting on them
//	@Tags			directory
//	@Produce		json
//	@Success		200	{object}	DirectoryStatusResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/directory/status [get]
func (app *application) getDirectoryStatusHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}

	resp := DirectoryStatusResponse{}
	switch {
	case isDirectoryPreviewer(user):
		resp = DirectoryStatusResponse{Access: true, Preview: true, Welcomed: true}
	case user.Role == store.RoleHacker:
		status, err := app.store.Directory.GetStatus(r.Context(), user.ID)
		if err != nil {
			app.internalServerError(w, r, err)
			return
		}
		resp = DirectoryStatusResponse{Access: status.Member, Welcomed: status.Welcomed, PendingRequests: status.PendingRequests}
	}

	if err := app.jsonResponse(w, http.StatusOK, resp); err != nil {
		app.internalServerError(w, r, err)
	}
}

// listDirectoryHandler returns every listed member.
//
//	@Summary		List directory members
//	@Description	Every hacker with a confirmed RSVP who has saved a card with a display name, plus the caller's own card, as the caller sees them. Discord and contacts are only filled for the caller and their accepted connections. Admins also see hidden members.
//	@Tags			directory
//	@Produce		json
//	@Success		200	{object}	DirectoryListResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/directory [get]
func (app *application) listDirectoryHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}

	// shortcut: one unpaginated response; one event's RSVPs fit, paginate if it passes ~1 MB.
	members, err := app.store.Directory.ListMembers(r.Context(), user.ID, isDirectoryPreviewer(user))
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	resp := DirectoryListResponse{Members: make([]DirectoryMemberResponse, len(members))}
	for i := range members {
		resp.Members[i] = newDirectoryMemberResponse(&members[i])
	}
	if err := app.jsonResponse(w, http.StatusOK, resp); err != nil {
		app.internalServerError(w, r, err)
	}
}

func (app *application) writeMyDirectoryProfile(w http.ResponseWriter, r *http.Request, user *store.User, status int) {
	member, err := app.store.Directory.GetMember(r.Context(), user.ID, user.ID)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.forbiddenResponse(w, r, err)
			return
		}
		app.internalServerError(w, r, err)
		return
	}
	self, err := app.store.Directory.GetSelf(r.Context(), user.ID)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, status, DirectoryMeResponse{
		Member:        newDirectoryMemberResponse(member),
		DiscordLocked: self.DiscordLocked,
		Hidden:        self.Hidden,
	}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// getMyDirectoryProfileHandler returns the caller's own card.
//
//	@Summary		Get my directory profile
//	@Description	The caller's own directory card with their Discord and contacts, and whether Discord is locked to the RSVP
//	@Tags			directory
//	@Produce		json
//	@Success		200	{object}	DirectoryMeResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/directory/me [get]
func (app *application) getMyDirectoryProfileHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}
	app.writeMyDirectoryProfile(w, r, user, http.StatusOK)
}

func optionalText(s string) *string {
	s = strings.TrimSpace(s)
	if s == "" {
		return nil
	}
	return &s
}

func trimmedList(items []string) []string {
	out := []string{}
	for _, item := range items {
		if item = strings.TrimSpace(item); item != "" {
			out = append(out, item)
		}
	}
	return out
}

// updateMyDirectoryProfileHandler saves the caller's card.
//
//	@Summary		Update my directory profile
//	@Description	Saves the caller's directory card. Discord can only be set by hackers whose RSVP has none (promoted walk-ins). Visibility is set separately, through PUT /directory/me/hidden.
//	@Tags			directory
//	@Accept			json
//	@Produce		json
//	@Param			profile	body		UpdateDirectoryProfilePayload	true	"Directory profile"
//	@Success		200		{object}	DirectoryMeResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/directory/me [put]
func (app *application) updateMyDirectoryProfileHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}

	var req UpdateDirectoryProfilePayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.Struct(req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	profile := store.DirectoryProfile{
		DisplayName:        optionalText(req.DisplayName),
		Pronouns:           optionalText(req.Pronouns),
		IcebreakerQuestion: optionalText(req.IcebreakerQuestion),
		IcebreakerAnswer:   optionalText(req.IcebreakerAnswer),
		Skills:             trimmedList(req.Skills),
		Interests:          trimmedList(req.Interests),
		Pace:               req.Pace,
		TeammatesWanted:    req.TeammatesWanted,
		Contacts:           []store.DirectoryContact{},
	}
	if profile.DisplayName == nil {
		app.badRequestResponse(w, r, errors.New("display_name is required"))
		return
	}
	if profile.IcebreakerAnswer != nil && profile.IcebreakerQuestion == nil {
		app.badRequestResponse(w, r, errors.New("pick an icebreaker question to answer"))
		return
	}
	for _, c := range req.Contacts {
		c.Label = strings.TrimSpace(c.Label)
		c.Value = strings.TrimSpace(c.Value)
		if c.Value == "" {
			continue
		}
		if c.Type != "other" {
			c.Label = ""
		}
		profile.Contacts = append(profile.Contacts, c)
	}

	var discord *string
	if req.DiscordUsername != nil {
		self, err := app.store.Directory.GetSelf(r.Context(), user.ID)
		if err != nil {
			app.internalServerError(w, r, err)
			return
		}
		if self.DiscordLocked {
			app.badRequestResponse(w, r, errors.New("discord comes from your RSVP and can't be changed here"))
			return
		}
		trimmed := strings.TrimSpace(*req.DiscordUsername)
		discord = &trimmed
	}

	if err := app.store.Directory.UpsertProfile(r.Context(), user.ID, &profile, discord); err != nil {
		app.internalServerError(w, r, err)
		return
	}
	app.writeMyDirectoryProfile(w, r, user, http.StatusOK)
}

// setMyDirectoryHiddenHandler hides or shows the caller's own card.
//
//	@Summary		Hide my directory card
//	@Description	Takes the caller's card out of the directory, or puts it back. Saved at once, apart from the rest of the card. While hidden they can still browse, but not send requests.
//	@Tags			directory
//	@Accept			json
//	@Produce		json
//	@Param			hidden	body		DirectoryHiddenPayload	true	"Hidden flag"
//	@Success		200		{object}	DirectoryMeResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/directory/me/hidden [put]
func (app *application) setMyDirectoryHiddenHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}

	var req DirectoryHiddenPayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := app.store.Directory.SetHiddenBySelf(r.Context(), user.ID, req.Hidden); err != nil {
		app.internalServerError(w, r, err)
		return
	}
	app.writeMyDirectoryProfile(w, r, user, http.StatusOK)
}

// markDirectoryWelcomedHandler records that the caller saw the welcome.
//
//	@Summary		Mark directory welcome seen
//	@Description	Records that the caller has seen the directory welcome, so it isn't shown again on any device
//	@Tags			directory
//	@Success		204
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/directory/me/welcomed [post]
func (app *application) markDirectoryWelcomedHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}
	if err := app.store.Directory.MarkWelcomed(r.Context(), user.ID); err != nil {
		app.internalServerError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// getDirectoryPhotoHandler redirects to a member's photo.
//
//	@Summary		View a member's photo
//	@Description	Redirects to a signed URL for a directory member's photo, or their Google picture. 404 when they have none.
//	@Tags			directory
//	@Param			userID	path	string	true	"Member user ID"
//	@Success		302
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		404	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/directory/{userID}/photo [get]
func (app *application) getDirectoryPhotoHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}
	member, ok := app.loadDirectoryMember(w, r, user)
	if !ok {
		return
	}
	url := app.photoURL(r.Context(), member.PhotoPath, member.ProfilePictureURL)
	if url == nil {
		app.notFoundResponse(w, r, errors.New("no photo"))
		return
	}
	// Signed URLs live 15 minutes; matches getMyPhotoHandler.
	w.Header().Set("Cache-Control", "private, max-age=600")
	http.Redirect(w, r, *url, http.StatusFound)
}

// loadDirectoryMember resolves the {userID} member as the caller sees them.
// Hidden members are only visible to admins.
func (app *application) loadDirectoryMember(w http.ResponseWriter, r *http.Request, viewer *store.User) (*store.DirectoryMember, bool) {
	member, err := app.store.Directory.GetMember(r.Context(), viewer.ID, chi.URLParam(r, "userID"))
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, err)
			return nil, false
		}
		app.internalServerError(w, r, err)
		return nil, false
	}
	if (member.Hidden || member.HiddenBySelf) && !isDirectoryPreviewer(viewer) && member.UserID != viewer.ID {
		app.notFoundResponse(w, r, store.ErrNotFound)
		return nil, false
	}
	return member, true
}

// connectDirectoryHandler sends a connect request.
//
//	@Summary		Connect with a member
//	@Description	Asks a member to connect, with an optional note. If they had already asked, this connects you straight away. You need a photo and a display name, and at most 50 requests can wait on an answer.
//	@Tags			directory
//	@Accept			json
//	@Produce		json
//	@Param			userID	path		string					true	"Member user ID"
//	@Param			request	body		DirectoryConnectPayload	true	"Optional note"
//	@Success		200		{object}	DirectoryMemberResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		404		{object}	object{error=string}
//	@Failure		409		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/directory/{userID}/connect [post]
func (app *application) connectDirectoryHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}

	var req DirectoryConnectPayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.Struct(req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	targetID := chi.URLParam(r, "userID")
	if targetID == user.ID {
		app.badRequestResponse(w, r, errors.New("you can't connect with yourself"))
		return
	}

	me, err := app.store.Directory.GetMember(r.Context(), user.ID, user.ID)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if me.Hidden {
		app.forbiddenResponse(w, r, errors.New("your directory card is hidden by an organizer"))
		return
	}
	if me.HiddenBySelf {
		app.forbiddenResponse(w, r, errors.New("show your card in the directory to send requests"))
		return
	}
	if me.DisplayName == nil || directoryPhotoURL(me) == nil {
		app.badRequestResponse(w, r, errors.New("add a photo and a display name before connecting"))
		return
	}
	if _, ok := app.loadDirectoryMember(w, r, user); !ok {
		return
	}

	outcome, err := app.store.Directory.Connect(r.Context(), user.ID, targetID, optionalText(req.Note), directoryMaxPendingRequests)
	if err != nil {
		switch {
		case errors.Is(err, store.ErrDirectoryRequestLimit):
			writeJSONError(w, http.StatusConflict, fmt.Sprintf("you have %d requests waiting on an answer; withdraw some first", directoryMaxPendingRequests))
		case errors.Is(err, store.ErrConflict):
			app.conflictResponse(w, r, err)
		default:
			app.internalServerError(w, r, err)
		}
		return
	}

	name := directoryName(me)
	switch outcome {
	case store.ConnectCreated:
		app.notifyDirectoryMember(r.Context(), targetID, "New connect request",
			name+" wants to connect with you.", "/app/directory?tab=requests")
	case store.ConnectAccepted:
		app.notifyDirectoryMember(r.Context(), targetID, "You're connected",
			"You and "+name+" are connected. Say hi on Discord!", "/app/directory?user="+user.ID)
	}

	app.writeDirectoryMember(w, r, user.ID, targetID)
}

func (app *application) writeDirectoryMember(w http.ResponseWriter, r *http.Request, viewerID, userID string) {
	member, err := app.store.Directory.GetMember(r.Context(), viewerID, userID)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusOK, newDirectoryMemberResponse(member)); err != nil {
		app.internalServerError(w, r, err)
	}
}

// acceptDirectoryConnectionHandler accepts a request addressed to the caller.
//
//	@Summary		Accept a connect request
//	@Description	Accepts a pending request addressed to the caller and returns the requester, now with their Discord and contacts
//	@Tags			directory
//	@Produce		json
//	@Param			connectionID	path		string	true	"Connection ID"
//	@Success		200				{object}	DirectoryMemberResponse
//	@Failure		401				{object}	object{error=string}
//	@Failure		403				{object}	object{error=string}
//	@Failure		404				{object}	object{error=string}
//	@Failure		500				{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/directory/connections/{connectionID}/accept [post]
func (app *application) acceptDirectoryConnectionHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}

	requesterID, err := app.store.Directory.RespondToConnection(r.Context(), chi.URLParam(r, "connectionID"), user.ID, true)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, err)
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	me, err := app.store.Directory.GetMember(r.Context(), user.ID, user.ID)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	app.notifyDirectoryMember(r.Context(), requesterID, "Request accepted",
		directoryName(me)+" accepted your connect request. Their Discord is on their card.", "/app/directory?user="+user.ID)

	app.writeDirectoryMember(w, r, user.ID, requesterID)
}

// declineDirectoryConnectionHandler declines a request addressed to the caller.
//
//	@Summary		Decline a connect request
//	@Description	Declines a pending request addressed to the caller. The requester isn't told and can't ask again.
//	@Tags			directory
//	@Param			connectionID	path	string	true	"Connection ID"
//	@Success		204
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		404	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/directory/connections/{connectionID}/decline [post]
func (app *application) declineDirectoryConnectionHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}

	if _, err := app.store.Directory.RespondToConnection(r.Context(), chi.URLParam(r, "connectionID"), user.ID, false); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, err)
			return
		}
		app.internalServerError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// deleteDirectoryConnectionHandler withdraws a request or removes a connection.
//
//	@Summary		Withdraw or remove a connection
//	@Description	Withdraws a request the caller sent, or removes a connection, which hides both sides' contacts again
//	@Tags			directory
//	@Param			connectionID	path	string	true	"Connection ID"
//	@Success		204
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		404	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/directory/connections/{connectionID} [delete]
func (app *application) deleteDirectoryConnectionHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}

	if err := app.store.Directory.DeleteConnection(r.Context(), chi.URLParam(r, "connectionID"), user.ID); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, err)
			return
		}
		app.internalServerError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// setDirectoryHiddenHandler hides or restores a member's card.
//
//	@Summary		Hide a directory member (Admin)
//	@Description	Hides a member's card from the directory, or restores it. A hidden member can still browse but can't send requests.
//	@Tags			directory
//	@Accept			json
//	@Param			userID	path	string					true	"Member user ID"
//	@Param			hidden	body	DirectoryHiddenPayload	true	"Hidden flag"
//	@Success		204
//	@Failure		400	{object}	object{error=string}
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		404	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/directory/{userID}/hidden [put]
func (app *application) setDirectoryHiddenHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}

	var req DirectoryHiddenPayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	member, ok := app.loadDirectoryMember(w, r, user)
	if !ok {
		return
	}
	if err := app.store.Directory.SetHidden(r.Context(), member.UserID, req.Hidden); err != nil {
		app.internalServerError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// notifyDirectoryMember puts a notification in userID's feed and pushes it to
// their devices. Both are best effort: the connection itself already happened.
func (app *application) notifyDirectoryMember(ctx context.Context, userID, title, body, url string) {
	n := &store.UserNotification{UserID: userID, Title: title, Body: body, URL: &url}
	if err := app.store.UserNotifications.Create(ctx, n); err != nil {
		app.logger.Warnw("failed to record directory notification", "user_id", userID, "error", err)
		return
	}
	if !app.pushConfigured() {
		return
	}
	subs, err := app.store.PushSubscriptions.ListByUserIDs(ctx, []string{userID})
	if err != nil || len(subs) == 0 {
		if err != nil {
			app.logger.Warnw("failed to load push subscriptions", "user_id", userID, "error", err)
		}
		return
	}

	app.backgroundJobs.Add(1)
	go func() {
		defer app.backgroundJobs.Done()
		ctx, cancel := context.WithTimeout(context.Background(), directoryPushTimeout)
		defer cancel()
		payload := pushPayload{ID: "directory-" + n.ID, Title: title, Body: body, URL: &url}
		if _, err := app.sendPushToSubscriptions(ctx, subs, payload, app.webpushOptions(directoryPushTTL)); err != nil {
			app.logger.Warnw("directory push failed", "user_id", userID, "error", err)
		}
	}()
}
