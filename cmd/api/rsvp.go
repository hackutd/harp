package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/hackutd/harp/internal/store"
)

// RSVPResponse is the hacker-facing view of their RSVP state plus the
// configurable form schema needed to render the RSVP form.
type RSVPResponse struct {
	RSVPStatus      store.RSVPStatus               `json:"rsvp_status"`
	RSVPResponses   json.RawMessage                `json:"rsvp_responses" swaggertype:"object"`
	RSVPSubmittedAt *time.Time                     `json:"rsvp_submitted_at"`
	RSVPSchema      []store.ApplicationSchemaField `json:"rsvp_schema"`
	RSVPEnabled     bool                           `json:"rsvp_enabled"`
}

type ForfeitRSVPsPayload struct {
	ApplicationIDs []string `json:"application_ids" validate:"required,min=1,max=500,dive,uuid"`
}

type ForfeitRSVPsResponse struct {
	Forfeited int64 `json:"forfeited"`
	// Skipped were not forfeited: already RSVP'd, or their acceptance is not released.
	Skipped int64 `json:"skipped"`
}

type SubmitRSVPPayload struct {
	Status    store.RSVPStatus `json:"status" validate:"required,oneof=confirmed declined"`
	Responses json.RawMessage  `json:"responses" swaggertype:"object"`
}

// getMyRSVPHandler returns the authenticated user's RSVP state and form schema
//
//	@Summary		Get RSVP
//	@Description	Returns the authenticated user's RSVP state along with the configurable RSVP form schema and whether RSVPs are currently open. Application must be accepted.
//	@Tags			hackers
//	@Produce		json
//	@Success		200	{object}	RSVPResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}	"Application not accepted"
//	@Failure		404	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/applications/me/rsvp [get]
func (app *application) getMyRSVPHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, nil)
		return
	}

	application, err := app.store.Application.GetByUserID(r.Context(), user.ID)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, errors.New("application not found"))
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	showReleasedDecision(application)

	if application.Status != store.StatusAccepted {
		app.forbiddenResponse(w, r, errors.New("application is not accepted"))
		return
	}

	fullSchema, err := app.store.Settings.GetRSVPSchema(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	schema, _ := applicantFields(fullSchema)

	enabled, err := app.store.Settings.GetRSVPEnabled(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	response := RSVPResponse{
		RSVPStatus:      application.RSVPStatus,
		RSVPResponses:   application.RSVPResponses,
		RSVPSubmittedAt: application.RSVPSubmittedAt,
		RSVPSchema:      schema,
		RSVPEnabled:     enabled,
	}

	if err := app.jsonResponse(w, http.StatusOK, response); err != nil {
		app.internalServerError(w, r, err)
	}
}

// submitMyRSVPHandler submits the authenticated user's one-shot RSVP decision
//
//	@Summary		Submit RSVP
//	@Description	Submits the authenticated user's RSVP decision (confirm or decline). Confirming requires all required RSVP schema fields to be filled. Application must be accepted and RSVP must still be pending. This is a one-shot action.
//	@Tags			hackers
//	@Accept			json
//	@Produce		json
//	@Param			rsvp	body		SubmitRSVPPayload	true	"RSVP decision and form responses"
//	@Success		200		{object}	RSVPResponse
//	@Failure		400		{object}	object{error=string}	"Missing required fields"
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}	"Application not accepted or RSVPs closed"
//	@Failure		404		{object}	object{error=string}
//	@Failure		409		{object}	object{error=string}	"RSVP already submitted"
//	@Security		CookieAuth
//	@Router			/applications/me/rsvp [post]
func (app *application) submitMyRSVPHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, nil)
		return
	}

	application, err := app.store.Application.GetByUserID(r.Context(), user.ID)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, errors.New("application not found"))
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	showReleasedDecision(application)

	if application.Status != store.StatusAccepted {
		app.forbiddenResponse(w, r, errors.New("application is not accepted"))
		return
	}

	if application.RSVPStatus == store.RSVPForfeited {
		app.conflictResponse(w, r, errors.New("rsvp has expired"))
		return
	}
	if application.RSVPStatus != store.RSVPPending {
		app.conflictResponse(w, r, errors.New("rsvp already submitted"))
		return
	}

	var req SubmitRSVPPayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	if err := Validate.Struct(req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	fullSchema, err := app.store.Settings.GetRSVPSchema(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	schema, _ := applicantFields(fullSchema)

	// Declining a spot never requires form answers; confirming must satisfy
	// the configured RSVP schema.
	rsvpResponses := json.RawMessage(`{}`)
	if req.Status == store.RSVPConfirmed {
		responses := make(map[string]interface{})
		if req.Responses != nil {
			if err := json.Unmarshal(req.Responses, &responses); err != nil {
				app.badRequestResponse(w, r, errors.New("responses must be a JSON object"))
				return
			}
		}

		if validationErrors := validateResponses(schema, responses, finalValidation); len(validationErrors) > 0 {
			app.validationErrorResponse(w, r, validationErrors)
			return
		}

		if req.Responses != nil {
			rsvpResponses = req.Responses
		}
	}

	application.RSVPStatus = req.Status
	application.RSVPResponses = rsvpResponses

	if err := app.store.Application.SubmitRSVP(r.Context(), application); err != nil {
		if errors.Is(err, store.ErrConflict) {
			app.conflictResponse(w, r, errors.New("rsvp already submitted or no longer available"))
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	enabled, err := app.store.Settings.GetRSVPEnabled(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	response := RSVPResponse{
		RSVPStatus:      application.RSVPStatus,
		RSVPResponses:   application.RSVPResponses,
		RSVPSubmittedAt: application.RSVPSubmittedAt,
		RSVPSchema:      schema,
		RSVPEnabled:     enabled,
	}

	if err := app.jsonResponse(w, http.StatusOK, response); err != nil {
		app.internalServerError(w, r, err)
	}
}

// withdrawMyRSVPHandler gives back the authenticated user's confirmed spot
//
//	@Summary		Withdraw RSVP
//	@Description	Gives back the authenticated user's confirmed spot. Afterwards they can no longer RSVP or check in; only a super admin's RSVP reset reopens it. Allowed while RSVPs are closed, refused once checked in.
//	@Tags			hackers
//	@Produce		json
//	@Success		200	{object}	RSVPResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}	"Application not accepted"
//	@Failure		404	{object}	object{error=string}
//	@Failure		409	{object}	object{error=string}	"RSVP not confirmed or already checked in"
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/applications/me/rsvp/withdraw [post]
func (app *application) withdrawMyRSVPHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, nil)
		return
	}

	application, err := app.store.Application.GetByUserID(r.Context(), user.ID)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, errors.New("application not found"))
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	showReleasedDecision(application)

	if application.Status != store.StatusAccepted {
		app.forbiddenResponse(w, r, errors.New("application is not accepted"))
		return
	}

	if application.RSVPStatus != store.RSVPConfirmed {
		app.conflictResponse(w, r, errors.New("only a confirmed rsvp can be withdrawn"))
		return
	}

	if err := app.store.Application.WithdrawRSVP(r.Context(), application); err != nil {
		if errors.Is(err, store.ErrConflict) {
			app.conflictResponse(w, r, errors.New("rsvp can no longer be withdrawn: you are already checked in"))
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	app.requestLogger(r).Infow("rsvp withdrawn by hacker",
		"user_id", user.ID,
		"application_id", application.ID,
	)

	fullSchema, err := app.store.Settings.GetRSVPSchema(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	schema, _ := applicantFields(fullSchema)

	enabled, err := app.store.Settings.GetRSVPEnabled(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	response := RSVPResponse{
		RSVPStatus:      application.RSVPStatus,
		RSVPResponses:   application.RSVPResponses,
		RSVPSubmittedAt: application.RSVPSubmittedAt,
		RSVPSchema:      schema,
		RSVPEnabled:     enabled,
	}

	if err := app.jsonResponse(w, http.StatusOK, response); err != nil {
		app.internalServerError(w, r, err)
	}
}

// forfeitRSVPsHandler gives up the spots of accepted hackers who never RSVP'd
//
//	@Summary		Forfeit pending RSVPs (Super Admin)
//	@Description	Marks the listed applications' pending RSVPs as forfeited so the hackers can no longer RSVP or check in. The application and its answers are kept, and a reset of the RSVP reopens it. Only released acceptances with a pending RSVP change; the rest are counted as skipped.
//	@Tags			superadmin/applications
//	@Accept			json
//	@Produce		json
//	@Param			body	body		ForfeitRSVPsPayload	true	"Applications to forfeit (at most 500)"
//	@Success		200		{object}	ForfeitRSVPsResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/applications/rsvp/forfeit [post]
func (app *application) forfeitRSVPsHandler(w http.ResponseWriter, r *http.Request) {
	var req ForfeitRSVPsPayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	if err := Validate.Struct(req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	forfeited, err := app.store.Application.ForfeitPendingRSVPs(r.Context(), req.ApplicationIDs)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	var actorID string
	if actor := getUserFromContext(r.Context()); actor != nil {
		actorID = actor.ID
	}
	app.requestLogger(r).Infow("pending rsvps forfeited by super admin",
		"actor_id", actorID,
		"requested", len(req.ApplicationIDs),
		"forfeited", forfeited,
	)

	if err := app.jsonResponse(w, http.StatusOK, ForfeitRSVPsResponse{
		Forfeited: forfeited,
		Skipped:   int64(len(req.ApplicationIDs)) - forfeited,
	}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// resetApplicationRSVPHandler clears a hacker's one-shot RSVP so they can decide again
//
//	@Summary		Reset RSVP (Super Admin)
//	@Description	Clears a hacker's submitted RSVP so they can claim or decline their spot again. The travel RSVP is cleared along with it — it is only reachable through a confirmed RSVP — and any uploaded travel receipts are removed from object storage.
//	@Tags			superadmin/applications
//	@Produce		json
//	@Param			applicationID	path		string	true	"Application ID"
//	@Success		200				{object}	ApplicationResponse
//	@Failure		400				{object}	object{error=string}
//	@Failure		401				{object}	object{error=string}
//	@Failure		403				{object}	object{error=string}
//	@Failure		404				{object}	object{error=string}
//	@Failure		500				{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/applications/{applicationID}/rsvp/reset [post]
func (app *application) resetApplicationRSVPHandler(w http.ResponseWriter, r *http.Request) {
	applicationID := chi.URLParam(r, "applicationID")
	if applicationID == "" {
		app.badRequestResponse(w, r, errors.New("application ID is required"))
		return
	}

	application, receiptPaths, err := app.store.Application.ResetRSVP(r.Context(), applicationID)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, errors.New("application not found"))
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	app.logRSVPReset(r, "rsvp", application, receiptPaths)
	app.deleteTravelReceiptObjects(receiptPaths)

	if err := app.jsonResponse(w, http.StatusOK, ApplicationResponse{Application: application}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// logRSVPReset records who reset which RSVP, since the reset discards the
// hacker's submitted answers and there is no other trail of it.
func (app *application) logRSVPReset(r *http.Request, kind string, application *store.Application, receiptPaths []string) {
	var actorID string
	if actor := getUserFromContext(r.Context()); actor != nil {
		actorID = actor.ID
	}

	app.requestLogger(r).Infow("rsvp reset by super admin",
		"kind", kind,
		"actor_id", actorID,
		"application_id", application.ID,
		"user_id", application.UserID,
		"receipts_detached", len(receiptPaths),
	)
}
