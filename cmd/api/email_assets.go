package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strings"

	"github.com/go-chi/chi/v5"

	"github.com/hackutd/harp/internal/gcs"
	"github.com/hackutd/harp/internal/mailer"
	"github.com/hackutd/harp/internal/store"
)

const (
	emailAssetFolder      = "email-assets"
	emailAttachmentFolder = "email-attachments"
	// maxEmailAttachments keeps a send under the mail providers' size limits:
	// three 5 MB PDFs ride along with every message.
	maxEmailAttachments = 3
	// maxEmailAttachmentBytes matches the 5 MB the PDF upload URL is signed for.
	maxEmailAttachmentBytes = 5 * 1024 * 1024
)

// emailImageExtensions are the image types emails can show; Outlook for
// Windows can't display WebP, so it isn't one.
var emailImageExtensions = map[string]string{
	"image/png":  "png",
	"image/jpeg": "jpg",
	"image/gif":  "gif",
}

var emailImageContentTypes = map[string]string{"png": "image/png", "jpg": "image/jpeg", "gif": "image/gif"}

var emailAssetIDPattern = regexp.MustCompile(`^[0-9a-f]{32}\.(png|jpg|gif)$`)

var (
	errEmailUploadsNotConfigured = errors.New("email uploads are not configured")
	// errEmailAttachmentInvalid marks attachment problems the editor can fix.
	errEmailAttachmentInvalid = errors.New("invalid attachments")
)

type EmailImageUploadPayload struct {
	ContentType string `json:"content_type" validate:"required,oneof=image/png image/jpeg image/gif"`
}

type EmailImageUploadResponse struct {
	UploadURL string `json:"upload_url"`
	// URL is where the image is served once uploaded, for the template's <img>.
	URL string `json:"url"`
}

type EmailAttachmentUploadPayload struct {
	Filename string `json:"filename" validate:"required,max=200"`
}

type EmailAttachmentUploadResponse struct {
	UploadURL  string                `json:"upload_url"`
	Attachment store.EmailAttachment `json:"attachment"`
}

func emailAttachmentPath(id string) string {
	return fmt.Sprintf("%s/%s.pdf", emailAttachmentFolder, id)
}

// emailImageUploadURLHandler signs an upload for an image an email shows.
//
//	@Summary		Get email image upload URL (Super Admin)
//	@Description	Returns a signed URL to PUT a PNG, JPEG or GIF of up to 2 MB to, and the permanent public URL the image is served from once uploaded, for an email's <img>. Uploaded images are never changed or deleted, so emails already sent keep showing them.
//	@Tags			superadmin/emails
//	@Accept			json
//	@Produce		json
//	@Param			body	body		EmailImageUploadPayload	true	"Image type"
//	@Success		200		{object}	EmailImageUploadResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Failure		503		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/emails/images/upload-url [post]
func (app *application) emailImageUploadURLHandler(w http.ResponseWriter, r *http.Request) {
	var payload EmailImageUploadPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if app.gcsClient == nil {
		writeJSONError(w, http.StatusServiceUnavailable, errEmailUploadsNotConfigured.Error())
		return
	}

	randomID, err := randomHex(randomResumeObjectIDBytes)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	id := randomID + "." + emailImageExtensions[payload.ContentType]
	uploadURL, err := app.gcsClient.GenerateImageUploadURL(r.Context(), emailAssetFolder+"/"+id, payload.ContentType)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	resp := EmailImageUploadResponse{
		UploadURL: uploadURL,
		URL:       strings.TrimSuffix(app.config.frontendURL, "/") + "/v1/public/email/assets/" + id,
	}
	if err := app.jsonResponse(w, http.StatusOK, resp); err != nil {
		app.internalServerError(w, r, err)
	}
}

// emailAttachmentUploadURLHandler signs an upload for a PDF to attach.
//
//	@Summary		Get email attachment upload URL (Super Admin)
//	@Description	Returns a signed URL to PUT a PDF of up to 5 MB to, and the attachment to add to a template's attachments once it is uploaded. The filename is what recipients see; .pdf is added when missing.
//	@Tags			superadmin/emails
//	@Accept			json
//	@Produce		json
//	@Param			body	body		EmailAttachmentUploadPayload	true	"Attachment filename"
//	@Success		200		{object}	EmailAttachmentUploadResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Failure		503		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/emails/attachments/upload-url [post]
func (app *application) emailAttachmentUploadURLHandler(w http.ResponseWriter, r *http.Request) {
	var payload EmailAttachmentUploadPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	payload.Filename = strings.TrimSpace(payload.Filename)
	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if strings.ContainsAny(payload.Filename, "/\\\r\n\"") {
		app.badRequestResponse(w, r, errors.New("filename can't contain slashes, quotes or line breaks"))
		return
	}
	if !strings.HasSuffix(strings.ToLower(payload.Filename), ".pdf") {
		payload.Filename += ".pdf"
	}
	if app.gcsClient == nil {
		writeJSONError(w, http.StatusServiceUnavailable, errEmailUploadsNotConfigured.Error())
		return
	}

	id, err := randomHex(randomResumeObjectIDBytes)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	// shortcut: attachments are PDFs of up to 5 MB because they reuse the
	// resume upload signing; add a signer per type if other files are needed.
	uploadURL, err := app.gcsClient.GenerateUploadURL(r.Context(), emailAttachmentPath(id))
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	resp := EmailAttachmentUploadResponse{UploadURL: uploadURL, Attachment: store.EmailAttachment{ID: id, Filename: payload.Filename}}
	if err := app.jsonResponse(w, http.StatusOK, resp); err != nil {
		app.internalServerError(w, r, err)
	}
}

// getEmailAssetHandler serves an image uploaded for emails.
//
//	@Summary		Email image (Public)
//	@Description	An image uploaded on the Emails page. Keyless, since mail clients load it straight from an <img>, and cached for good: an image is never replaced under the same ID.
//	@Tags			public
//	@Produce		png,jpeg,gif
//	@Param			assetID	path	string	true	"Image ID with extension"
//	@Success		200
//	@Failure		404	{object}	object{error=string}
//	@Router			/public/email/assets/{assetID} [get]
func (app *application) getEmailAssetHandler(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "assetID")
	if !emailAssetIDPattern.MatchString(id) || app.gcsClient == nil {
		app.notFoundResponse(w, r, errors.New("image not found"))
		return
	}

	obj, err := app.gcsClient.OpenObject(r.Context(), emailAssetFolder+"/"+id)
	if errors.Is(err, gcs.ErrObjectNotExist) {
		app.notFoundResponse(w, r, errors.New("image not found"))
		return
	}
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	defer obj.Close()

	w.Header().Set("Content-Type", emailImageContentTypes[id[strings.LastIndexByte(id, '.')+1:]])
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if _, err := io.Copy(w, obj); err != nil {
		app.logger.Warnw("failed to stream email image", "error", err, "asset_id", id)
	}
}

// checkEmailAttachments refuses attachments that were never uploaded, so a
// save can't produce a template every send would fail on.
func (app *application) checkEmailAttachments(ctx context.Context, attachments store.EmailAttachments) error {
	if len(attachments) == 0 {
		return nil
	}
	if len(attachments) > maxEmailAttachments {
		return fmt.Errorf("%w: at most %d files", errEmailAttachmentInvalid, maxEmailAttachments)
	}
	if app.gcsClient == nil {
		return errEmailUploadsNotConfigured
	}
	for _, a := range attachments {
		ok, err := app.gcsClient.ObjectExists(ctx, emailAttachmentPath(a.ID))
		if err != nil {
			return err
		}
		if !ok {
			return fmt.Errorf("%w: %s hasn't finished uploading; attach it again", errEmailAttachmentInvalid, a.Filename)
		}
	}
	return nil
}

func (app *application) attachmentErrorResponse(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, errEmailAttachmentInvalid):
		app.badRequestResponse(w, r, err)
	case errors.Is(err, errEmailUploadsNotConfigured):
		writeJSONError(w, http.StatusServiceUnavailable, err.Error())
	default:
		app.internalServerError(w, r, err)
	}
}

// emailAttachmentFiles loads the attachments' bytes. An attachment's file
// never changes under its ID, so each is read from storage once and cached.
//
// shortcut: the cache only grows, bounded by the few PDFs organizers attach;
// evict old entries if attachments ever become common.
func (app *application) emailAttachmentFiles(ctx context.Context, attachments store.EmailAttachments) ([]mailer.Attachment, error) {
	files := make([]mailer.Attachment, 0, len(attachments))
	for _, a := range attachments {
		content, ok := app.emailAttachmentCache.Load(a.ID)
		if !ok {
			if app.gcsClient == nil {
				return nil, errEmailUploadsNotConfigured
			}
			obj, err := app.gcsClient.OpenObject(ctx, emailAttachmentPath(a.ID))
			if err != nil {
				return nil, fmt.Errorf("opening attachment %s: %w", a.Filename, err)
			}
			data, err := io.ReadAll(io.LimitReader(obj, maxEmailAttachmentBytes+1))
			obj.Close()
			if err != nil {
				return nil, fmt.Errorf("reading attachment %s: %w", a.Filename, err)
			}
			content, _ = app.emailAttachmentCache.LoadOrStore(a.ID, data)
		}
		files = append(files, mailer.Attachment{Filename: a.Filename, ContentType: "application/pdf", Content: content.([]byte)})
	}
	return files, nil
}

// mailerTemplate is t as the mailer sends it, attachments loaded.
func (app *application) mailerTemplate(ctx context.Context, t store.EmailTemplate) (mailer.Template, error) {
	files, err := app.emailAttachmentFiles(ctx, t.Attachments)
	if err != nil {
		return mailer.Template{}, err
	}
	_, builtin := mailer.BuiltinByKey(t.Key)
	return mailer.Template{Subject: t.Subject, HTML: t.HTML, FromName: t.FromName, ReplyTo: t.ReplyTo, AttachQR: t.AttachQR, Attachments: files,
		Unsubscribe: !builtin}, nil
}

// savedEmailTemplate is the mailer's template lookup: the template saved for
// a built-in email, or nil while it still uses the bundled one.
func (app *application) savedEmailTemplate(key string) (*mailer.Template, error) {
	ctx, cancel := context.WithTimeout(context.Background(), decisionEmailMarkTimeout)
	defer cancel()

	saved, err := app.store.EmailTemplates.Get(ctx, key)
	if errors.Is(err, store.ErrNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	t, err := app.mailerTemplate(ctx, *saved)
	if err != nil {
		return nil, err
	}
	return &t, nil
}
