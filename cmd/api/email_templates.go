package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/hackutd/harp/internal/mailer"
	"github.com/hackutd/harp/internal/store"
)

// emailTemplateVersionLimit is how many past saves the history shows.
const emailTemplateVersionLimit = 50

// emailBannerPath serves the banner so previews can show what cid: points at.
const emailBannerPath = "/v1/public/email/banner.jpg"

type EmailTemplatePayload struct {
	// Name is only used by custom campaigns; a built-in keeps its own.
	Name     string `json:"name" validate:"max=100"`
	Subject  string `json:"subject" validate:"required,max=300"`
	HTML     string `json:"html" validate:"required,max=500000"`
	FromName string `json:"from_name" validate:"max=100"`
	ReplyTo  string `json:"reply_to" validate:"omitempty,email,max=254"`
	AttachQR bool   `json:"attach_qr"`
	// Attachments are PDFs uploaded through the attachment upload URL.
	Attachments store.EmailAttachments `json:"attachments" validate:"dive"`
}

func (p EmailTemplatePayload) template() mailer.Template {
	return mailer.Template{Subject: p.Subject, HTML: p.HTML, FromName: p.FromName, ReplyTo: p.ReplyTo, AttachQR: p.AttachQR}
}

type CreateEmailTemplatePayload struct {
	Name string `json:"name" validate:"required,max=100"`
}

type EmailPreviewPayload struct {
	// Key is the template being edited, so its rules (a sign-in link, a QR
	// code) are checked.
	Key string `json:"key" validate:"required"`
	EmailTemplatePayload
}

// template is the edited email as it would go out, unsubscribe link included
// for a custom one.
func (p EmailPreviewPayload) template() mailer.Template {
	t := p.EmailTemplatePayload.template()
	_, builtin := mailer.BuiltinByKey(p.Key)
	t.Unsubscribe = !builtin
	return t
}

type EmailTemplateSummary struct {
	Key         string     `json:"key"`
	Name        string     `json:"name"`
	Kind        string     `json:"kind" enums:"decision,automatic,campaign"`
	Description string     `json:"description"`
	Customized  bool       `json:"customized"`
	UpdatedAt   *time.Time `json:"updated_at"`
}

type EmailTemplateListResponse struct {
	Templates []EmailTemplateSummary `json:"templates"`
}

type EmailTemplateResponse struct {
	// Template is what is sent today: the saved template, or the built-in.
	Template    store.EmailTemplate `json:"template"`
	Kind        string              `json:"kind" enums:"decision,automatic,campaign"`
	Description string              `json:"description"`
	Customized  bool                `json:"customized"`
	// Default is a built-in email's bundled content, for "Reset to default".
	// Null for a custom campaign.
	Default *store.EmailTemplate `json:"default"`
}

type EmailTemplateVersionsResponse struct {
	Versions []store.EmailTemplateVersion `json:"versions"`
}

type EmailPreviewResponse struct {
	Subject string `json:"subject"`
	HTML    string `json:"html"`
	// Problem says why the template can't be saved or sent as it stands. HTML
	// is empty when it didn't render at all.
	Problem string `json:"problem"`
}

type TestEmailResponse struct {
	SentTo string `json:"sent_to"`
}

func builtinEmailTemplate(b mailer.Builtin) store.EmailTemplate {
	d := b.Default
	return store.EmailTemplate{Key: b.Key, Name: b.Name, Subject: d.Subject, HTML: d.HTML, FromName: d.FromName, ReplyTo: d.ReplyTo, AttachQR: d.AttachQR,
		Attachments: store.EmailAttachments{}}
}

// emailTemplateResponse describes the template under key; saved is nil when a
// built-in has never been edited.
func emailTemplateResponse(key string, saved *store.EmailTemplate) EmailTemplateResponse {
	b, builtin := mailer.BuiltinByKey(key)
	if !builtin {
		return EmailTemplateResponse{Template: *saved, Kind: mailer.KindCampaign, Customized: true}
	}
	def := builtinEmailTemplate(b)
	resp := EmailTemplateResponse{Template: def, Kind: b.Kind, Description: b.Description, Default: &def}
	if saved != nil {
		resp.Template = *saved
		resp.Customized = true
	}
	return resp
}

// emailSampleData is the sample recipient addressed by the first name on the
// signed-in super admin's application, keeping "Alex" when there is none.
func (app *application) emailSampleData(ctx context.Context, user *store.User) mailer.TemplateData {
	data := mailer.SampleData(user.ID, user.Email)
	// Your own code, so a test send's QR scans like a real one.
	data.QRCode = app.personCode(user.ID)
	if a, err := app.store.Application.GetByUserID(ctx, user.ID); err == nil {
		var responses map[string]any
		_ = json.Unmarshal(a.Responses, &responses)
		if first, _ := responses["first_name"].(string); strings.TrimSpace(first) != "" {
			data.Name = strings.TrimSpace(first)
		}
	}
	return data
}

// checkEmailTemplate renders t with data and applies the rules of the email
// under key. It returns the rendered email.
func (app *application) checkEmailTemplate(key string, t mailer.Template, data mailer.TemplateData) (subject, html string, err error) {
	if strings.ContainsAny(t.FromName, "\r\n") {
		return "", "", errors.New("from name must be one line")
	}
	subject, html, err = app.mailer.Preview(t, data)
	if err != nil {
		return "", "", err
	}
	return subject, html, mailer.Check(key, t, html)
}

// listEmailTemplatesHandler lists every email that can be edited.
//
//	@Summary		List email templates (Super Admin)
//	@Description	Returns the built-in emails in a fixed order, marking those saved with edits, followed by custom campaigns in the order they were created.
//	@Tags			superadmin/emails
//	@Produce		json
//	@Success		200	{object}	EmailTemplateListResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/emails/templates [get]
func (app *application) listEmailTemplatesHandler(w http.ResponseWriter, r *http.Request) {
	saved, err := app.store.EmailTemplates.List(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	byKey := make(map[string]store.EmailTemplate, len(saved))
	for _, t := range saved {
		byKey[t.Key] = t
	}

	summaries := make([]EmailTemplateSummary, 0, len(mailer.Builtins)+len(saved))
	for _, b := range mailer.Builtins {
		s := EmailTemplateSummary{Key: b.Key, Name: b.Name, Kind: b.Kind, Description: b.Description}
		if t, ok := byKey[b.Key]; ok {
			s.Customized = true
			s.UpdatedAt = &t.UpdatedAt
		}
		summaries = append(summaries, s)
	}
	for _, t := range saved {
		if _, builtin := mailer.BuiltinByKey(t.Key); builtin {
			continue
		}
		summaries = append(summaries, EmailTemplateSummary{Key: t.Key, Name: t.Name, Kind: mailer.KindCampaign, Customized: true, UpdatedAt: &t.UpdatedAt})
	}

	if err := app.jsonResponse(w, http.StatusOK, EmailTemplateListResponse{Templates: summaries}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// getEmailTemplateHandler returns one template.
//
//	@Summary		Get email template (Super Admin)
//	@Description	Returns the template sent today under key (the saved one, or the built-in when it was never edited) and, for a built-in, its bundled default.
//	@Tags			superadmin/emails
//	@Produce		json
//	@Param			key	path		string	true	"Template key"
//	@Success		200	{object}	EmailTemplateResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		404	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/emails/templates/{key} [get]
func (app *application) getEmailTemplateHandler(w http.ResponseWriter, r *http.Request) {
	key := chi.URLParam(r, "key")
	_, builtin := mailer.BuiltinByKey(key)

	saved, err := app.store.EmailTemplates.Get(r.Context(), key)
	switch {
	case errors.Is(err, store.ErrNotFound) && builtin:
		saved = nil
	case errors.Is(err, store.ErrNotFound):
		app.notFoundResponse(w, r, errors.New("email template not found"))
		return
	case err != nil:
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, emailTemplateResponse(key, saved)); err != nil {
		app.internalServerError(w, r, err)
	}
}

// createEmailTemplateHandler starts a custom campaign.
//
//	@Summary		Create custom email (Super Admin)
//	@Description	Creates a custom campaign email from the starter template.
//	@Tags			superadmin/emails
//	@Accept			json
//	@Produce		json
//	@Param			body	body		CreateEmailTemplatePayload	true	"Campaign name"
//	@Success		201		{object}	EmailTemplateResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/emails/templates [post]
func (app *application) createEmailTemplateHandler(w http.ResponseWriter, r *http.Request) {
	var payload CreateEmailTemplatePayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	payload.Name = strings.TrimSpace(payload.Name)
	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	user := getUserFromContext(r.Context())

	starter := mailer.CampaignStarter
	t := store.EmailTemplate{Name: payload.Name, Subject: starter.Subject, HTML: starter.HTML}
	if err := app.store.EmailTemplates.Save(r.Context(), &t, false, user.ID); err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusCreated, emailTemplateResponse(t.Key, &t)); err != nil {
		app.internalServerError(w, r, err)
	}
}

// saveEmailTemplateHandler saves an edit to a template.
//
//	@Summary		Save email template (Super Admin)
//	@Description	Saves the template under key and records the save in its history. A built-in email's saved template is used for every send from then on. The template is rendered with sample data first and refused when it doesn't render, or breaks a rule of its email: the sign-in email must include {{.MagicLink}}, the QR email must attach the QR code, and emails sent before the recipient has an account can't attach one.
//	@Tags			superadmin/emails
//	@Accept			json
//	@Produce		json
//	@Param			key		path		string					true	"Template key"
//	@Param			body	body		EmailTemplatePayload	true	"Template"
//	@Success		200		{object}	EmailTemplateResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		404		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/emails/templates/{key} [put]
func (app *application) saveEmailTemplateHandler(w http.ResponseWriter, r *http.Request) {
	key := chi.URLParam(r, "key")
	var payload EmailTemplatePayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	user := getUserFromContext(r.Context())

	b, builtin := mailer.BuiltinByKey(key)
	name := strings.TrimSpace(payload.Name)
	if builtin {
		name = b.Name
	} else if name == "" {
		app.badRequestResponse(w, r, errors.New("name is required"))
		return
	}
	if _, _, err := app.checkEmailTemplate(key, payload.template(), mailer.SampleData(user.ID, user.Email)); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := app.checkEmailAttachments(r.Context(), payload.Attachments); err != nil {
		app.attachmentErrorResponse(w, r, err)
		return
	}

	t := store.EmailTemplate{
		Key: key, Name: name, Subject: payload.Subject, HTML: payload.HTML,
		FromName: payload.FromName, ReplyTo: payload.ReplyTo, AttachQR: payload.AttachQR,
		Attachments: payload.Attachments,
	}
	// A built-in is created on its first save; a campaign must already exist.
	if err := app.store.EmailTemplates.Save(r.Context(), &t, builtin, user.ID); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, errors.New("email template not found"))
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, emailTemplateResponse(key, &t)); err != nil {
		app.internalServerError(w, r, err)
	}
}

// deleteEmailTemplateHandler deletes a custom campaign.
//
//	@Summary		Delete custom email (Super Admin)
//	@Description	Deletes a custom campaign and its history. Built-in emails can't be deleted; save their default to reset one.
//	@Tags			superadmin/emails
//	@Param			key	path	string	true	"Template key"
//	@Success		204
//	@Failure		400	{object}	object{error=string}
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		404	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/emails/templates/{key} [delete]
func (app *application) deleteEmailTemplateHandler(w http.ResponseWriter, r *http.Request) {
	key := chi.URLParam(r, "key")
	if _, builtin := mailer.BuiltinByKey(key); builtin {
		app.badRequestResponse(w, r, errors.New("built-in emails can't be deleted; reset it to its default instead"))
		return
	}

	if err := app.store.EmailTemplates.Delete(r.Context(), key); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, errors.New("email template not found"))
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	w.WriteHeader(http.StatusNoContent)
}

// listEmailTemplateVersionsHandler returns a template's past saves.
//
//	@Summary		List email template history (Super Admin)
//	@Description	Returns the most recent saves of the template under key, newest first, with who saved each. Empty for a built-in that was never edited.
//	@Tags			superadmin/emails
//	@Produce		json
//	@Param			key	path		string	true	"Template key"
//	@Success		200	{object}	EmailTemplateVersionsResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/emails/templates/{key}/versions [get]
func (app *application) listEmailTemplateVersionsHandler(w http.ResponseWriter, r *http.Request) {
	versions, err := app.store.EmailTemplates.ListVersions(r.Context(), chi.URLParam(r, "key"), emailTemplateVersionLimit)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, EmailTemplateVersionsResponse{Versions: versions}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// previewEmailHandler renders an unsaved template with sample data.
//
//	@Summary		Preview email (Super Admin)
//	@Description	Renders the template as it would be sent, addressed to the signed-in super admin by the first name on their application (Alex when there is none) at their email. A template that doesn't render, or breaks a rule of its email, still returns 200 with the reason in problem, since previews run while the template is being typed.
//	@Tags			superadmin/emails
//	@Accept			json
//	@Produce		json
//	@Param			body	body		EmailPreviewPayload	true	"Template to preview"
//	@Success		200		{object}	EmailPreviewResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/emails/preview [post]
func (app *application) previewEmailHandler(w http.ResponseWriter, r *http.Request) {
	var payload EmailPreviewPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	var resp EmailPreviewResponse
	subject, html, err := app.checkEmailTemplate(payload.Key, payload.template(), app.emailSampleData(r.Context(), getUserFromContext(r.Context())))
	if err != nil {
		resp.Problem = err.Error()
	}
	resp.Subject = subject
	// SendGrid fills in the unsubscribe link per recipient; the preview has none.
	resp.HTML = strings.NewReplacer(mailer.BrandImageSrc, emailBannerPath, mailer.UnsubscribeTag, "#").Replace(html)

	if err := app.jsonResponse(w, http.StatusOK, resp); err != nil {
		app.internalServerError(w, r, err)
	}
}

// sendTestEmailHandler emails an unsaved template to the signed-in super admin.
//
//	@Summary		Send test email (Super Admin)
//	@Description	Sends the template, filled with sample data and the first name on their application (Alex when there is none), to the signed-in super admin's own email. Refused when the template doesn't render or breaks a rule of its email.
//	@Tags			superadmin/emails
//	@Accept			json
//	@Produce		json
//	@Param			body	body		EmailPreviewPayload	true	"Template to send"
//	@Success		200		{object}	TestEmailResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/emails/test [post]
func (app *application) sendTestEmailHandler(w http.ResponseWriter, r *http.Request) {
	var payload EmailPreviewPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	user := getUserFromContext(r.Context())

	t := payload.template()
	data := app.emailSampleData(r.Context(), user)
	if _, _, err := app.checkEmailTemplate(payload.Key, t, data); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := app.checkEmailAttachments(r.Context(), payload.Attachments); err != nil {
		app.attachmentErrorResponse(w, r, err)
		return
	}
	files, err := app.emailAttachmentFiles(r.Context(), payload.Attachments)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	t.Attachments = files
	if err := app.mailer.SendTemplate(user.Email, data.Name, t, data); err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, TestEmailResponse{SentTo: user.Email}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// getEmailBannerHandler serves the banner that emails attach inline.
//
//	@Summary		Email banner (Public)
//	@Description	The banner image emails show by Content-ID, served so previews can display it. Not secret: every email carries it.
//	@Tags			public
//	@Produce		jpeg
//	@Success		200
//	@Router			/public/email/banner.jpg [get]
func (app *application) getEmailBannerHandler(w http.ResponseWriter, r *http.Request) {
	data, contentType := mailer.BrandImage()
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Content-Length", strconv.Itoa(len(data)))
	w.Header().Set("Cache-Control", "public, max-age=86400")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	_, _ = w.Write(data)
}
