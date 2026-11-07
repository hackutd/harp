package main

import (
	"context"
	"encoding/csv"
	"encoding/json"
	"errors"
	"net/http"
	"sync"

	"github.com/go-chi/chi/v5"

	"github.com/hackutd/harp/internal/mailer"
	"github.com/hackutd/harp/internal/store"
)

const (
	// emailAudienceSampleSize is how many recipients the send step lists.
	emailAudienceSampleSize = 25
	emailSendHistoryLimit   = 50
	// emailRecipientFallbackName fills {{.Name}} for someone with no first
	// name on file, so "Hi {{.Name}}!" still reads as "Hi there!".
	emailRecipientFallbackName = "there"
)

var (
	errEmailNotSendable = errors.New("only custom emails and the QR code email can be sent from the Emails page; send decisions with Send decisions")
	errEmptyAudience    = errors.New("nobody matches this audience")
	errQRNeedsAccounts  = errors.New("the QR code email can only go to people with an account; remove the addresses without one")
)

type EmailAudiencePayload struct {
	TemplateKey string              `json:"template_key" validate:"required"`
	Audience    store.EmailAudience `json:"audience"`
}

type EmailAudienceResponse struct {
	Total          int `json:"total"`
	AlreadySent    int `json:"already_sent"`
	WithoutAccount int `json:"without_account"`
	// Sample is the first recipients by email.
	Sample []store.EmailRecipient `json:"sample"`
}

type SendEmailPayload struct {
	EmailAudiencePayload
	// SkipAlreadySent leaves out anyone an earlier send of this template reached.
	SkipAlreadySent bool `json:"skip_already_sent"`
	// SendPush also alerts recipients who enabled notifications to check
	// their inbox. The alert never includes the email's content.
	SendPush bool `json:"send_push"`
}

type SendEmailResponse struct {
	SendID         string `json:"send_id"`
	Queued         int    `json:"queued"`
	Skipped        int    `json:"skipped"`
	PushRecipients int    `json:"push_recipients"`
}

type EmailSendListResponse struct {
	Sends []store.EmailSend `json:"sends"`
}

type EmailSendFailuresResponse struct {
	Failures []store.EmailSendFailure `json:"failures"`
}

// sendableTemplate loads the template under key as it would be sent. Built-in
// emails other than the QR code depend on data only their own flow has.
func (app *application) sendableTemplate(ctx context.Context, key string) (mailer.Template, string, error) {
	b, builtin := mailer.BuiltinByKey(key)
	if builtin && key != mailer.KeyQR {
		return mailer.Template{}, "", errEmailNotSendable
	}
	saved, err := app.store.EmailTemplates.Get(ctx, key)
	if errors.Is(err, store.ErrNotFound) && builtin {
		return b.Default, b.Name, nil
	}
	if err != nil {
		return mailer.Template{}, "", err
	}
	t, err := app.mailerTemplate(ctx, *saved)
	return t, saved.Name, err
}

func validateAudience(a store.EmailAudience) error {
	if err := Validate.Struct(a); err != nil {
		return err
	}
	if a.Mode == store.AudienceModeList && len(a.Emails) == 0 {
		return errors.New("paste at least one email address")
	}
	return nil
}

// emailAudienceHandler counts and samples who a send would reach.
//
//	@Summary		Preview email audience (Super Admin)
//	@Description	Returns how many people the audience reaches, how many an earlier send of the template already reached, how many pasted addresses have no account, and the first recipients by email. In filter mode every set filter must match and application filters only match people with an application; statuses are what the hacker sees (submitted means under review, not yet released). In list mode only the pasted emails count.
//	@Tags			superadmin/emails
//	@Accept			json
//	@Produce		json
//	@Param			body	body		EmailAudiencePayload	true	"Template and audience"
//	@Success		200		{object}	EmailAudienceResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/emails/audience [post]
func (app *application) emailAudienceHandler(w http.ResponseWriter, r *http.Request) {
	var payload EmailAudiencePayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := validateAudience(payload.Audience); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	recipients, err := app.store.EmailSends.Recipients(r.Context(), payload.Audience, payload.TemplateKey)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	resp := EmailAudienceResponse{Total: len(recipients), Sample: recipients[:min(len(recipients), emailAudienceSampleSize)]}
	for _, rec := range recipients {
		if rec.AlreadySent {
			resp.AlreadySent++
		}
		if rec.UserID == nil {
			resp.WithoutAccount++
		}
	}

	if err := app.jsonResponse(w, http.StatusOK, resp); err != nil {
		app.internalServerError(w, r, err)
	}
}

// exportEmailAudienceHandler downloads an audience as CSV.
//
//	@Summary		Export email audience (Super Admin)
//	@Description	Downloads everyone a filter-mode audience reaches as CSV: email, first name. The audience is the same JSON the audience preview takes, passed in the audience query parameter.
//	@Tags			superadmin/emails
//	@Produce		text/csv
//	@Param			audience	query		string	true	"Audience as JSON"
//	@Success		200			{file}		file
//	@Failure		400			{object}	object{error=string}
//	@Failure		401			{object}	object{error=string}
//	@Failure		403			{object}	object{error=string}
//	@Failure		500			{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/emails/audience/export.csv [get]
func (app *application) exportEmailAudienceHandler(w http.ResponseWriter, r *http.Request) {
	var audience store.EmailAudience
	if err := json.Unmarshal([]byte(r.URL.Query().Get("audience")), &audience); err != nil {
		app.badRequestResponse(w, r, errors.New("audience must be JSON"))
		return
	}
	if audience.Mode != store.AudienceModeFilter {
		app.badRequestResponse(w, r, errors.New("only a filtered audience can be exported"))
		return
	}
	if err := validateAudience(audience); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	recipients, err := app.store.EmailSends.Recipients(r.Context(), audience, "")
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="emails.csv"`)
	out := csv.NewWriter(w)
	_ = out.Write([]string{"Email", "First name"})
	for _, rec := range recipients {
		_ = out.Write([]string{csvCell(rec.Email), csvCell(deref(rec.FirstName))})
	}
	out.Flush()
}

// sendEmailHandler sends a saved template to an audience in the background.
//
//	@Summary		Send email (Super Admin)
//	@Description	Sends the saved version of a custom email, or the QR code email, to everyone the audience reaches, optionally skipping anyone an earlier send of it already reached. Unsaved edits are never sent. Sending happens in the background and each recipient is recorded as sent or failed in the send history. With send_push, recipients who enabled notifications are also told to check their inbox. Returns 409 while another send, decision emails included, is still running.
//	@Tags			superadmin/emails
//	@Accept			json
//	@Produce		json
//	@Param			body	body		SendEmailPayload	true	"Template, audience and options"
//	@Success		202		{object}	SendEmailResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		404		{object}	object{error=string}
//	@Failure		409		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/emails/sends [post]
func (app *application) sendEmailHandler(w http.ResponseWriter, r *http.Request) {
	var payload SendEmailPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := validateAudience(payload.Audience); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	t, name, err := app.sendableTemplate(r.Context(), payload.TemplateKey)
	switch {
	case errors.Is(err, errEmailNotSendable):
		app.badRequestResponse(w, r, err)
		return
	case errors.Is(err, store.ErrNotFound):
		app.notFoundResponse(w, r, errors.New("email template not found"))
		return
	case err != nil:
		app.internalServerError(w, r, err)
		return
	}

	resp, err := app.queueEmailSend(r, payload, t, name)
	switch {
	case errors.Is(err, errEmailSendInFlight):
		app.conflictResponse(w, r, err)
		return
	case errors.Is(err, errEmptyAudience), errors.Is(err, errQRNeedsAccounts):
		app.badRequestResponse(w, r, err)
		return
	case err != nil:
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusAccepted, resp); err != nil {
		app.internalServerError(w, r, err)
	}
}

// queueEmailSend records the send and hands it to a background goroutine.
// Like decision emails, it holds the single send slot from before the
// recipient query until the last message is out.
func (app *application) queueEmailSend(r *http.Request, payload SendEmailPayload, t mailer.Template, name string) (*SendEmailResponse, error) {
	if !app.emailSendInFlight.CompareAndSwap(false, true) {
		return nil, errEmailSendInFlight
	}
	handedOff := false
	defer func() {
		if !handedOff {
			app.emailSendInFlight.Store(false)
		}
	}()

	all, err := app.store.EmailSends.Recipients(r.Context(), payload.Audience, payload.TemplateKey)
	if err != nil {
		return nil, err
	}
	recipients := all
	if payload.SkipAlreadySent {
		recipients = make([]store.EmailRecipient, 0, len(all))
		for _, rec := range all {
			if !rec.AlreadySent {
				recipients = append(recipients, rec)
			}
		}
	}
	if len(recipients) == 0 {
		return nil, errEmptyAudience
	}

	userIDs := make([]string, 0, len(recipients))
	for _, rec := range recipients {
		if rec.UserID != nil {
			userIDs = append(userIDs, *rec.UserID)
		} else if t.AttachQR {
			return nil, errQRNeedsAccounts
		}
	}

	var pushSubs []store.PushSubscription
	if payload.SendPush && app.pushConfigured() && len(userIDs) > 0 {
		if pushSubs, err = app.store.PushSubscriptions.ListByUserIDs(r.Context(), userIDs); err != nil {
			return nil, err
		}
	}

	audience, err := json.Marshal(payload.Audience)
	if err != nil {
		return nil, err
	}
	send := store.EmailSend{TemplateKey: payload.TemplateKey, TemplateName: name, Audience: audience}
	user := getUserFromContext(r.Context())
	if err := app.store.EmailSends.Create(r.Context(), &send, user.ID, recipients); err != nil {
		return nil, err
	}

	app.requestLogger(r).Infow("dispatching email send",
		"send_id", send.ID,
		"template_key", payload.TemplateKey,
		"queued", len(recipients),
		"skipped", len(all)-len(recipients),
		"push_recipients", countDistinctUsers(pushSubs),
		"admin_id", user.ID,
	)

	handedOff = true
	app.backgroundJobs.Add(1)
	go func() {
		defer app.backgroundJobs.Done()
		defer app.emailSendInFlight.Store(false)
		app.dispatchEmailSend(send.ID, t, recipients, nil)
		app.dispatchEmailSendPush(send.ID, pushSubs)
	}()

	return &SendEmailResponse{
		SendID:         send.ID,
		Queued:         len(recipients),
		Skipped:        len(all) - len(recipients),
		PushRecipients: countDistinctUsers(pushSubs),
	}, nil
}

// dispatchEmailSend emails every recipient with bounded concurrency, recording
// each outcome. fill, when set, adds a recipient's own fields to their data.
// It runs outside the request, so it must not use its context.
func (app *application) dispatchEmailSend(sendID string, t mailer.Template, recipients []store.EmailRecipient, fill func(*mailer.TemplateData, store.EmailRecipient)) {
	var (
		wg        sync.WaitGroup
		mu        sync.Mutex
		failed    int
		semaphore = make(chan struct{}, decisionEmailConcurrency)
	)

	for _, rec := range recipients {
		wg.Add(1)
		go func() {
			defer wg.Done()
			semaphore <- struct{}{}
			defer func() { <-semaphore }()

			data := mailer.TemplateData{Name: emailRecipientFallbackName, Email: rec.Email}
			if rec.FirstName != nil && *rec.FirstName != "" {
				data.Name = *rec.FirstName
			}
			if rec.UserID != nil {
				data.UserID = *rec.UserID
				data.QRCode = app.personCode(*rec.UserID)
			}
			if fill != nil {
				fill(&data, rec)
			}

			sendErr := app.mailer.SendTemplate(rec.Email, deref(rec.FirstName), t, data)
			if sendErr != nil {
				app.logger.Errorw("failed to send email", "error", sendErr, "send_id", sendID, "user_id", data.UserID)
				mu.Lock()
				failed++
				mu.Unlock()
			}

			ctx, cancel := context.WithTimeout(context.Background(), decisionEmailMarkTimeout)
			defer cancel()
			if err := app.store.EmailSends.MarkRecipient(ctx, sendID, rec.Email, sendErr); err != nil {
				app.logger.Errorw("failed to record email send outcome", "error", err, "send_id", sendID, "user_id", data.UserID)
			}
		}()
	}
	wg.Wait()

	ctx, cancel := context.WithTimeout(context.Background(), decisionEmailMarkTimeout)
	defer cancel()
	if err := app.store.EmailSends.Finish(ctx, sendID); err != nil {
		app.logger.Errorw("failed to mark email send finished", "error", err, "send_id", sendID)
	}

	app.logger.Infow("finished email send", "send_id", sendID, "sent", len(recipients)-failed, "failed", failed)
}

// dispatchEmailSendPush tells recipients with notifications on that an email
// is waiting. Best effort: the email is the record of delivery.
func (app *application) dispatchEmailSendPush(sendID string, subs []store.PushSubscription) {
	if len(subs) == 0 {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), decisionPushTimeout)
	defer cancel()

	title := "New email"
	if name, err := app.store.Settings.GetHackathonName(ctx); err == nil && name != "" {
		title = "New email from " + name
	}
	payload := pushPayload{ID: "email-" + sendID, Title: title, Body: "We just emailed you. Check your inbox."}

	delivered, err := app.sendPushToSubscriptions(ctx, subs, payload, app.webpushOptions(decisionPushTTL))
	if err != nil {
		app.logger.Errorw("email send push failed", "error", err, "send_id", sendID, "subscriptions", len(subs), "delivered", delivered)
		return
	}
	app.logger.Infow("finished email send push", "send_id", sendID, "subscriptions", len(subs), "delivered", delivered)
}

// listEmailSendsHandler returns the send history.
//
//	@Summary		List email sends (Super Admin)
//	@Description	Returns the most recent sends from the Emails page, newest first, with how many recipients each reached and how many failed. A send with no finished_at is still going, or was cut off by a restart.
//	@Tags			superadmin/emails
//	@Produce		json
//	@Success		200	{object}	EmailSendListResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/emails/sends [get]
func (app *application) listEmailSendsHandler(w http.ResponseWriter, r *http.Request) {
	sends, err := app.store.EmailSends.List(r.Context(), emailSendHistoryLimit)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusOK, EmailSendListResponse{Sends: sends}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// listEmailSendFailuresHandler returns who one send couldn't reach.
//
//	@Summary		List failed recipients (Super Admin)
//	@Description	Returns the recipients one send couldn't reach, with the mail provider's reason.
//	@Tags			superadmin/emails
//	@Produce		json
//	@Param			sendID	path		string	true	"Send ID"
//	@Success		200		{object}	EmailSendFailuresResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/emails/sends/{sendID}/failures [get]
func (app *application) listEmailSendFailuresHandler(w http.ResponseWriter, r *http.Request) {
	sendID := chi.URLParam(r, "sendID")
	if Validate.Var(sendID, "uuid") != nil {
		app.badRequestResponse(w, r, errors.New("invalid send ID"))
		return
	}
	failures, err := app.store.EmailSends.ListFailures(r.Context(), sendID)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusOK, EmailSendFailuresResponse{Failures: failures}); err != nil {
		app.internalServerError(w, r, err)
	}
}
