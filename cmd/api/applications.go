package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/hackutd/harp/internal/store"
)

type UpdateApplicationPayload struct {
	Responses  json.RawMessage `json:"responses" swaggertype:"object"`
	ResumePath *string         `json:"resume_path"`
}

// HackerApplication is the hacker's own application. It leaves out the review
// internals of store.Application (votes, review counts and the AI assessment),
// which hackers never see.
type HackerApplication struct {
	ID         string                  `json:"id"`
	UserID     string                  `json:"user_id"`
	Status     store.ApplicationStatus `json:"status"`
	Responses  json.RawMessage         `json:"responses" swaggertype:"object"`
	ResumePath *string                 `json:"resume_path"`

	SubmittedAt *time.Time `json:"submitted_at"`
	CreatedAt   time.Time  `json:"created_at"`
	UpdatedAt   time.Time  `json:"updated_at"`
	MealGroup   *string    `json:"meal_group"`

	RSVPStatus      store.RSVPStatus `json:"rsvp_status"`
	RSVPResponses   json.RawMessage  `json:"rsvp_responses" swaggertype:"object"`
	RSVPSubmittedAt *time.Time       `json:"rsvp_submitted_at"`

	TravelStatus              store.TravelStatus `json:"travel_status"`
	TravelApprovedAmountCents *int64             `json:"travel_approved_amount_cents"`

	TravelRSVPStatus      store.RSVPStatus  `json:"travel_rsvp_status"`
	TravelRSVPResponses   json.RawMessage   `json:"travel_rsvp_responses" swaggertype:"object"`
	TravelRSVPSubmittedAt *time.Time        `json:"travel_rsvp_submitted_at"`
	TravelReceiptPaths    store.StringArray `json:"travel_receipt_paths" swaggertype:"array,string"`
}

func hackerApplication(a *store.Application) HackerApplication {
	return HackerApplication{
		ID:                        a.ID,
		UserID:                    a.UserID,
		Status:                    a.Status,
		Responses:                 a.Responses,
		ResumePath:                a.ResumePath,
		SubmittedAt:               a.SubmittedAt,
		CreatedAt:                 a.CreatedAt,
		UpdatedAt:                 a.UpdatedAt,
		MealGroup:                 a.MealGroup,
		RSVPStatus:                a.RSVPStatus,
		RSVPResponses:             a.RSVPResponses,
		RSVPSubmittedAt:           a.RSVPSubmittedAt,
		TravelStatus:              a.TravelStatus,
		TravelApprovedAmountCents: a.TravelApprovedAmountCents,
		TravelRSVPStatus:          a.TravelRSVPStatus,
		TravelRSVPResponses:       a.TravelRSVPResponses,
		TravelRSVPSubmittedAt:     a.TravelRSVPSubmittedAt,
		TravelReceiptPaths:        a.TravelReceiptPaths,
	}
}

// ApplicationWithSchema embeds the schema in the response for the hacker
type ApplicationWithSchema struct {
	HackerApplication
	ApplicationSchema []store.ApplicationSchemaField `json:"application_schema"`
	// Points is the user's total scan points; populated on read endpoints only.
	Points         int          `json:"points"`
	PromotedWalkIn bool         `json:"promoted_walk_in"`
	WalkInQueue    *WalkInQueue `json:"walk_in_queue"`
	// CheckedIn is whether the hacker has a check-in scan; set by
	// GET /applications/me only.
	CheckedIn bool `json:"checked_in"`
	// JuryTables are the judging tables the jury's CSV puts an accepted
	// hacker at; set by GET /applications/me only.
	JuryTables []store.JuryTable `json:"jury_tables"`
}

// AdminApplicationWithSchema is the full application with its schema, for
// admins.
type AdminApplicationWithSchema struct {
	*store.Application
	ApplicationSchema []store.ApplicationSchemaField `json:"application_schema"`
	Points            int                            `json:"points"`
}

// WalkInQueue is the user's live position in the walk-in queue.
type WalkInQueue struct {
	Position int `json:"position"`
	Length   int `json:"length"`
}

func isDecided(status store.ApplicationStatus) bool {
	switch status {
	case store.StatusAccepted, store.StatusRejected, store.StatusWaitlisted:
		return true
	}
	return false
}

// showReleasedDecision rewrites the application to what its hacker may see:
// the decision and travel decision the last decision release published, never
// one set since. A decision no release has covered reads as submitted and an
// undecided or unreleased travel decision as pending. A draft shows as is, since reopening is meant for the
// hacker to act on. It mutates the in-memory copy only: callers must not
// persist an application after this. Status gates that run afterwards (RSVP,
// travel RSVP) see the released decision.
func showReleasedDecision(a *store.Application) {
	if a.Status != store.StatusDraft {
		switch {
		case a.ReleasedStatus != nil:
			a.Status = *a.ReleasedStatus
		case isDecided(a.Status):
			a.Status = store.StatusSubmitted
		}
	}

	switch {
	case a.ReleasedTravelStatus != nil:
		a.TravelStatus = *a.ReleasedTravelStatus
		a.TravelApprovedAmountCents = a.ReleasedTravelAmountCents
	case a.TravelStatus == store.TravelApproved || a.TravelStatus == store.TravelRejected:
		a.TravelStatus = store.TravelPending
		a.TravelApprovedAmountCents = nil
	}

	// The copies have been applied; dropping them keeps the response to the
	// fields the hacker portal reads.
	a.ReleasedStatus, a.ReleasedTravelStatus, a.ReleasedTravelAmountCents = nil, nil, nil
	a.DecisionReleasedAt = nil
}

// showHackerDecision is showReleasedDecision plus the walk-in queue, which is
// never decision-released: a queued walk-in sees waitlisted and a promoted one
// sees accepted. It returns the walk-in state applied to the decision.
func (app *application) showHackerDecision(ctx context.Context, a *store.Application) (store.WalkInState, error) {
	live := a.Status
	showReleasedDecision(a)
	if live != store.StatusWaitlisted && (live != store.StatusAccepted || a.Status == store.StatusAccepted) {
		return store.WalkInNone, nil
	}
	state, err := app.store.WalkIns.State(ctx, a.UserID)
	if err != nil {
		return store.WalkInNone, err
	}
	switch {
	case live == store.StatusWaitlisted && state == store.WalkInQueued:
		a.Status = store.StatusWaitlisted
		return store.WalkInQueued, nil
	case live == store.StatusAccepted && state == store.WalkInPromoted:
		a.Status = store.StatusAccepted
		return store.WalkInPromoted, nil
	}
	return store.WalkInNone, nil
}

// userPoints returns the user's total scan points. Points are cosmetic, so a
// lookup failure is logged and reported as 0 rather than failing the request.
func (app *application) userPoints(r *http.Request, userID string) int {
	points, err := app.store.Scans.GetTotalPointsByUserID(r.Context(), userID)
	if err != nil {
		app.requestLogger(r).Warnw("failed to fetch scan points", "user_id", userID, "error", err)
		return 0
	}

	return points
}

// userCheckedIn reports whether the user has a scan of any check-in type,
// inactive types included as in the scanner's own gate. It only changes the
// status card, so a lookup failure is logged and reported as not checked in.
func (app *application) userCheckedIn(r *http.Request, userID string) bool {
	scanTypes, err := app.store.Settings.GetScanTypes(r.Context())
	if err != nil {
		app.requestLogger(r).Warnw("failed to fetch scan types for check-in status", "user_id", userID, "error", err)
		return false
	}
	var checkInTypes []string
	for _, st := range scanTypes {
		if st.Category == store.ScanCategoryCheckIn {
			checkInTypes = append(checkInTypes, st.Name)
		}
	}
	checkedIn, err := app.store.Scans.HasCheckIn(r.Context(), userID, checkInTypes)
	if err != nil {
		app.requestLogger(r).Warnw("failed to fetch check-in status", "user_id", userID, "error", err)
		return false
	}
	return checkedIn
}

// userJuryTables returns the user's judging tables. Like the check-in it only
// changes the status card, so a lookup failure is logged and shows none.
func (app *application) userJuryTables(r *http.Request, userID string) []store.JuryTable {
	tables, err := app.store.Jury.ForUser(r.Context(), userID)
	if err != nil {
		app.requestLogger(r).Warnw("failed to fetch judging tables", "user_id", userID, "error", err)
		return []store.JuryTable{}
	}
	return tables
}

// getOrCreateApplicationHandler returns or creates the user's hackathon application
//
//	@Summary		Get or create application
//	@Description	Returns the authenticated user's hackathon application. If no application exists, creates a new draft application.
//	@Tags			hackers
//	@Accept			json
//	@Produce		json
//	@Success		200	{object}	ApplicationWithSchema
//	@Failure		401	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/applications/me [get]
func (app *application) getOrCreateApplicationHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, nil)
		return
	}

	application, err := app.store.Application.GetByUserID(r.Context(), user.ID)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			// Create new draft application (app not found)
			application = &store.Application{UserID: user.ID}
			if err := app.store.Application.Create(r.Context(), application); err != nil {
				if errors.Is(err, store.ErrConflict) {
					// Race condition: another request created the application -> fetch it
					application, err = app.store.Application.GetByUserID(r.Context(), user.ID)
					if err != nil {
						app.internalServerError(w, r, err)
						return
					}
				} else {
					app.internalServerError(w, r, err)
					return
				}
			}
		} else {
			app.internalServerError(w, r, err)
			return
		}
	}

	walkInState, err := app.showHackerDecision(r.Context(), application)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	var walkInQueue *WalkInQueue
	if walkInState == store.WalkInQueued {
		position, length, err := app.store.WalkIns.Position(r.Context(), user.ID)
		if err != nil {
			app.internalServerError(w, r, err)
			return
		}
		if position > 0 {
			walkInQueue = &WalkInQueue{Position: position, Length: length}
		}
	}

	// Fetch the schema the applicant sees to embed in response, keeping any
	// since-hidden questions a submitted application answered
	schema, err := app.ownApplicationSchema(r, application)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	response := ApplicationWithSchema{
		HackerApplication: hackerApplication(application),
		ApplicationSchema: schema,
		Points:            app.userPoints(r, user.ID),
		PromotedWalkIn:    walkInState == store.WalkInPromoted,
		WalkInQueue:       walkInQueue,
		// Only an accepted hacker can check in, so no one else needs the lookup.
		CheckedIn: application.Status == store.StatusAccepted && app.userCheckedIn(r, user.ID),
	}
	// Only accepted hackers present at judging.
	if application.Status == store.StatusAccepted {
		response.JuryTables = app.userJuryTables(r, user.ID)
	}

	if err := app.jsonResponse(w, http.StatusOK, response); err != nil {
		app.internalServerError(w, r, err)
	}
}

// updateApplicationHandler partially updates the authenticated user's application
//
//	@Summary		Update application
//	@Description	Partially updates the authenticated user's application. Only fields included in the request body are updated. Application must be in draft status.
//	@Tags			hackers
//	@Accept			json
//	@Produce		json
//	@Param			application	body		UpdateApplicationPayload	true	"Fields to update"
//	@Success		200			{object}	ApplicationWithSchema
//	@Failure		400			{object}	object{error=string}
//	@Failure		401			{object}	object{error=string}
//	@Failure		404			{object}	object{error=string}
//	@Failure		409			{object}	object{error=string}	"Application not in draft status"
//	@Security		CookieAuth
//	@Router			/applications/me [patch]
func (app *application) updateApplicationHandler(w http.ResponseWriter, r *http.Request) {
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

	if application.Status != store.StatusDraft {
		app.conflictResponse(w, r, errors.New("cannot update submitted application"))
		return
	}

	var req UpdateApplicationPayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	schema, _, err := app.applicantSchema(r)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	// Only update if field is present in the request
	if req.Responses != nil {
		// Validate types against the schema before persisting. Required fields are
		// not enforced here so incomplete drafts can still be saved, but wrong types
		// (e.g. a non-numeric age) are rejected to keep downstream queries safe.
		var responses map[string]interface{}
		if err := json.Unmarshal(req.Responses, &responses); err != nil {
			app.badRequestResponse(w, r, errors.New("responses must be a JSON object"))
			return
		}

		if validationErrors := validateResponses(schema, responses, draftValidation); len(validationErrors) > 0 {
			app.validationErrorResponse(w, r, validationErrors)
			return
		}

		application.Responses = req.Responses
	}
	if req.ResumePath != nil {
		if !validResumeObjectPath(*req.ResumePath, user.ID) {
			app.badRequestResponse(w, r, errors.New("invalid resume path"))
			return
		}
		application.ResumePath = req.ResumePath
	}

	if err := app.store.Application.Update(r.Context(), application); err != nil {
		app.internalServerError(w, r, err)
		return
	}

	response := ApplicationWithSchema{
		HackerApplication: hackerApplication(application),
		ApplicationSchema: schema,
		Points:            app.userPoints(r, user.ID),
	}

	if err := app.jsonResponse(w, http.StatusOK, response); err != nil {
		app.internalServerError(w, r, err)
	}
}

// submitApplicationHandler submits the authenticated user's application for review
//
//	@Summary		Submit application
//	@Description	Submits the authenticated user's application for review. All required schema fields must be filled and acknowledgments must be accepted. Application must be in draft status.
//	@Tags			hackers
//	@Produce		json
//	@Success		200	{object}	HackerApplication
//	@Failure		400	{object}	object{error=string,fields=[]string}	"Missing required fields; fields lists the offending schema field ids"
//	@Failure		401	{object}	object{error=string}
//	@Failure		404	{object}	object{error=string}
//	@Failure		409	{object}	object{error=string}	"Application not in draft status"
//	@Security		CookieAuth
//	@Router			/applications/me/submit [post]
func (app *application) submitApplicationHandler(w http.ResponseWriter, r *http.Request) {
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

	if application.Status != store.StatusDraft {
		app.conflictResponse(w, r, errors.New("application already submitted"))
		return
	}

	// Fetch the schema the applicant was shown, for validation
	schema, withheld, err := app.applicantSchema(r)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	// Parse responses for validation
	var responses map[string]interface{}
	if application.Responses != nil {
		if err := json.Unmarshal(application.Responses, &responses); err != nil {
			responses = make(map[string]interface{})
		}
	} else {
		responses = make(map[string]interface{})
	}

	// Validate responses against schema
	validationErrors := validateResponses(schema, responses, finalValidation)

	if len(validationErrors) > 0 {
		app.validationErrorResponse(w, r, validationErrors)
		return
	}

	// A draft started while travel was open can still hold travel answers.
	// Drop them so the submitted application only carries questions the
	// applicant was asked when it went in.
	stripped := false
	for id := range withheld {
		if _, ok := responses[id]; ok {
			delete(responses, id)
			stripped = true
		}
	}
	if stripped {
		cleaned, err := json.Marshal(responses)
		if err != nil {
			app.internalServerError(w, r, err)
			return
		}
		application.Responses = cleaned
		if err := app.store.Application.Update(r.Context(), application); err != nil {
			app.internalServerError(w, r, err)
			return
		}
	}

	// Submit! The travel opt-in binding is resolved against the applicant's
	// schema, so an event that removed the checkbox or closed travel
	// applications simply requests no travel.
	optInFieldID := schemaContractFieldID(schema, travelOptInFieldID)
	if err := app.store.Application.Submit(r.Context(), application, optInFieldID); err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, hackerApplication(application)); err != nil {
		app.internalServerError(w, r, err)
	}
}

// fieldValidationError ties a validation failure to the schema field it belongs
// to, so the handler can report both the message and the offending field id.
type fieldValidationError struct {
	Field   string
	Message string
}

// validationMessages returns the human-readable half of each error.
func validationMessages(errs []fieldValidationError) []string {
	messages := make([]string, 0, len(errs))
	for _, e := range errs {
		messages = append(messages, e.Message)
	}
	return messages
}

// validationFieldIDs returns the offending field ids, deduplicated and in the
// order they were reported.
func validationFieldIDs(errs []fieldValidationError) []string {
	seen := make(map[string]struct{}, len(errs))
	fields := make([]string, 0, len(errs))
	for _, e := range errs {
		if _, ok := seen[e.Field]; ok {
			continue
		}
		seen[e.Field] = struct{}{}
		fields = append(fields, e.Field)
	}
	return fields
}

type responseValidationMode int

const (
	finalValidation responseValidationMode = iota
	draftValidation
)

// validateResponses checks answers against the live schema. Drafts may retain
// obsolete choices so schema edits cannot prevent saving progress. Final saves
// require current choices and required answers. Both modes enforce types and
// length/numeric limits on present values.
func validateResponses(schema []store.ApplicationSchemaField, responses map[string]interface{}, mode responseValidationMode) []fieldValidationError {
	var errs []fieldValidationError
	fail := func(fieldID, message string) {
		errs = append(errs, fieldValidationError{Field: fieldID, Message: message})
	}

	for _, field := range schema {
		val, exists := responses[field.ID]

		// A field hidden by an unsatisfied validation.show_if isn't being asked,
		// so it is never required — the client doesn't render it either. Type
		// checks on any leftover value still apply.
		hidden := false
		if showIf, ok := field.Validation["show_if"].(string); ok && showIf != "" {
			hidden = !conditionSatisfied(showIf, responses)
		}

		// A field with validation.required_if is required only when its
		// controller condition holds (e.g. travel questions are required only
		// when travel_reimbursement is checked, or flight fields only when
		// travel_rsvp_mode is "Flying").
		required := field.Required
		if !required {
			if requiredIf, ok := field.Validation["required_if"].(string); ok && requiredIf != "" {
				if conditionSatisfied(requiredIf, responses) {
					required = true
				}
			}
		}
		if hidden {
			required = false
		}

		// Required check
		if mode == finalValidation && required && (!exists || isEmpty(val)) {
			fail(field.ID, field.ID+" is required")
			continue
		}

		// Skip further validation if value is absent or empty
		if !exists || isEmpty(val) {
			continue
		}

		// Type-specific validation
		switch field.Type {
		case "text", "textarea", "phone":
			s, ok := val.(string)
			if !ok {
				fail(field.ID, field.ID+" must be a string")
				continue
			}
			if maxLen, ok := field.Validation["maxLength"]; ok {
				if ml, ok := maxLen.(float64); ok && float64(len(s)) > ml {
					fail(field.ID, fmt.Sprintf("%s exceeds max length of %d", field.ID, int(ml)))
				}
			}

		case "number":
			n, ok := val.(float64)
			if !ok {
				fail(field.ID, field.ID+" must be a number")
				continue
			}
			if minVal, ok := field.Validation["min"]; ok {
				if mv, ok := minVal.(float64); ok && n < mv {
					fail(field.ID, fmt.Sprintf("%s must be at least %v", field.ID, mv))
				}
			}
			if maxVal, ok := field.Validation["max"]; ok {
				if mv, ok := maxVal.(float64); ok && n > mv {
					fail(field.ID, fmt.Sprintf("%s must be at most %v", field.ID, mv))
				}
			}

		case "select":
			s, ok := val.(string)
			if !ok {
				fail(field.ID, field.ID+" must be a string")
				continue
			}
			if mode == finalValidation && len(field.Options) > 0 && !containsString(field.Options, s) {
				fail(field.ID, field.ID+" has invalid option: "+s)
			}

		case "multi_select":
			arr, ok := val.([]interface{})
			if !ok {
				fail(field.ID, field.ID+" must be an array")
				continue
			}
			for _, item := range arr {
				s, ok := item.(string)
				if !ok {
					fail(field.ID, field.ID+" array items must be strings")
					break
				}
				if mode == finalValidation && len(field.Options) > 0 && !containsString(field.Options, s) {
					fail(field.ID, field.ID+" has invalid option: "+s)
				}
			}

		case "checkbox":
			b, ok := val.(bool)
			if !ok {
				fail(field.ID, field.ID+" must be a boolean")
			} else if mode == finalValidation && required && !b {
				fail(field.ID, field.ID+" must be checked")
			}
		}
	}

	return errs
}

// conditionSatisfied evaluates a conditional-field controller expression from
// validation.show_if / required_if. The expression is either a checkbox field
// id ("field", satisfied when the response is true) or a select equality
// ("field=Value", satisfied when the response equals the value).
func conditionSatisfied(expr string, responses map[string]interface{}) bool {
	if fieldID, want, found := strings.Cut(expr, "="); found {
		got, _ := responses[fieldID].(string)
		return got == want
	}
	controller, ok := responses[expr].(bool)
	return ok && controller
}

// isEmpty checks if a response value is considered empty
func isEmpty(val interface{}) bool {
	if val == nil {
		return true
	}
	switch v := val.(type) {
	case string:
		return strings.TrimSpace(v) == ""
	case []interface{}:
		return len(v) == 0
	default:
		return false
	}
}

// containsString checks if a string slice contains the given value
func containsString(slice []string, val string) bool {
	for _, s := range slice {
		if s == val {
			return true
		}
	}
	return false
}

// getApplicationStatsHandler returns aggregated statistics for all applications
//
//	@Summary		Get application stats (Admin)
//	@Description	Returns aggregated statistics for all applications
//	@Tags			admin/applications
//	@Produce		json
//	@Success		200	{object}	store.ApplicationStats
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/applications/stats [get]
func (app *application) getApplicationStatsHandler(w http.ResponseWriter, r *http.Request) {
	stats, err := app.store.Application.GetStats(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, stats); err != nil {
		app.internalServerError(w, r, err)
	}
}

// ApplicationTimelineResponse is the per-day application activity series.
type ApplicationTimelineResponse struct {
	TimeZone string                           `json:"time_zone"`
	Timeline []store.ApplicationTimelinePoint `json:"timeline"`
}

// timezonePattern admits IANA names ("America/Chicago", "Etc/GMT+6") and
// "UTC". It only screens out junk before the query; Postgres decides whether
// the name actually exists.
var timezonePattern = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9_+\-/]{0,63}$`)

// getApplicationTimelineHandler returns started and submitted counts per day
//
//	@Summary		Get application timeline (Admin)
//	@Description	Returns per-day counts of started and submitted applications, bucketed by calendar day in the given IANA time zone (default UTC). Days with no activity are omitted.
//	@Tags			admin/applications
//	@Produce		json
//	@Param			tz	query		string	false	"IANA time zone, e.g. America/Chicago"
//	@Success		200	{object}	ApplicationTimelineResponse
//	@Failure		400	{object}	object{error=string}
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/applications/stats/timeline [get]
func (app *application) getApplicationTimelineHandler(w http.ResponseWriter, r *http.Request) {
	tz := r.URL.Query().Get("tz")
	if tz == "" {
		tz = "UTC"
	}
	if !timezonePattern.MatchString(tz) {
		app.badRequestResponse(w, r, store.ErrInvalidTimezone)
		return
	}

	timeline, err := app.store.Application.GetTimeline(r.Context(), tz)
	if err != nil {
		if errors.Is(err, store.ErrInvalidTimezone) {
			app.badRequestResponse(w, r, err)
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, ApplicationTimelineResponse{TimeZone: tz, Timeline: timeline}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// EventTimelineResponse is the per-hour scan series plus the configured
// hackathon dates (null when unset), which bound the chart's window.
type EventTimelineResponse struct {
	TimeZone  string                     `json:"time_zone"`
	StartDate *string                    `json:"start_date"`
	EndDate   *string                    `json:"end_date"`
	Timeline  []store.EventTimelinePoint `json:"timeline"`
}

// getEventTimelineHandler returns check-in and other scan counts per hour
//
//	@Summary		Get event timeline (Admin)
//	@Description	Returns per-hour counts of check-in scans and other scans, bucketed by clock hour in the given IANA time zone (default UTC), with the configured hackathon start and end dates. Hours with no scans are omitted.
//	@Tags			admin/applications
//	@Produce		json
//	@Param			tz	query		string	false	"IANA time zone, e.g. America/Chicago"
//	@Success		200	{object}	EventTimelineResponse
//	@Failure		400	{object}	object{error=string}
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/applications/stats/event-timeline [get]
func (app *application) getEventTimelineHandler(w http.ResponseWriter, r *http.Request) {
	tz := r.URL.Query().Get("tz")
	if tz == "" {
		tz = "UTC"
	}
	if !timezonePattern.MatchString(tz) {
		app.badRequestResponse(w, r, store.ErrInvalidTimezone)
		return
	}

	timeline, err := app.store.Application.GetEventTimeline(r.Context(), tz)
	if err != nil {
		if errors.Is(err, store.ErrInvalidTimezone) {
			app.badRequestResponse(w, r, err)
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	dateRange, err := app.store.Settings.GetHackathonDateRange(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	response := EventTimelineResponse{
		TimeZone:  tz,
		StartDate: dateRange.StartDate,
		EndDate:   dateRange.EndDate,
		Timeline:  timeline,
	}
	if err := app.jsonResponse(w, http.StatusOK, response); err != nil {
		app.internalServerError(w, r, err)
	}
}

// listApplicationsHandler lists all applications with cursor-based pagination
//
//	@Summary		List applications (Admin)
//	@Description	Lists all applications with cursor-based pagination and optional status filter
//	@Tags			admin/applications
//	@Produce		json
//	@Param			cursor				query		string	false	"Pagination cursor"
//	@Param			status				query		string	false	"Filter by status (draft, submitted, accepted, rejected, waitlisted)"
//	@Param			travel_status		query		string	false	"Filter by travel status (not_requested, pending, approved, rejected)"
//	@Param			rsvp_status			query		string	false	"Filter by RSVP status (pending, confirmed, declined, forfeited, withdrawn)"
//	@Param			travel_rsvp_status	query		string	false	"Filter by travel form status (pending, confirmed, declined)"
//	@Param			has_receipts		query		boolean	false	"Filter by whether at least one receipt was submitted"
//	@Param			travel_requested	query		boolean	false	"Filter by whether travel reimbursement was requested"
//	@Param			checked_in			query		boolean	false	"Filter by whether the hacker has a check-in scan"
//	@Param			limit				query		int		false	"Page size (default 50, max 100)"
//	@Param			direction			query		string	false	"Pagination direction: forward (default) or backward"
//	@Param			sort_by				query		string	false	"Sort column: created_at (default), accept_votes, reject_votes, waitlist_votes, travel_yes_votes"
//	@Success		200					{object}	store.ApplicationListResult
//	@Failure		400					{object}	object{error=string}
//	@Failure		401					{object}	object{error=string}
//	@Failure		403					{object}	object{error=string}
//	@Failure		500					{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/applications [get]
func (app *application) listApplicationsHandler(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()

	// Parse cursor
	var cursor *store.ApplicationCursor
	if cursorStr := query.Get("cursor"); cursorStr != "" {
		var err error
		cursor, err = store.DecodeCursor(cursorStr)
		if err != nil {
			app.badRequestResponse(w, r, errors.New("invalid cursor"))
			return
		}
	}

	// Parse status filter
	var filters store.ApplicationListFilters
	if statusStr := query.Get("status"); statusStr != "" {
		status := store.ApplicationStatus(statusStr)
		switch status {
		case store.StatusDraft, store.StatusSubmitted, store.StatusAccepted,
			store.StatusRejected, store.StatusWaitlisted:
			filters.Status = &status
		default:
			app.badRequestResponse(w, r, errors.New("invalid status value"))
			return
		}
	}

	// Parse travel status filter
	if travelStr := query.Get("travel_status"); travelStr != "" {
		travelStatus := store.TravelStatus(travelStr)
		switch travelStatus {
		case store.TravelNotRequested, store.TravelPending,
			store.TravelApproved, store.TravelRejected:
			filters.TravelStatus = &travelStatus
		default:
			app.badRequestResponse(w, r, errors.New("invalid travel_status value"))
			return
		}
	}

	parseRSVPStatus := func(value string) (*store.RSVPStatus, bool) {
		status := store.RSVPStatus(value)
		switch status {
		case store.RSVPPending, store.RSVPConfirmed, store.RSVPDeclined,
			store.RSVPForfeited, store.RSVPWithdrawn:
			return &status, true
		default:
			return nil, false
		}
	}
	if value := query.Get("rsvp_status"); value != "" {
		status, ok := parseRSVPStatus(value)
		if !ok {
			app.badRequestResponse(w, r, errors.New("invalid rsvp_status value"))
			return
		}
		filters.RSVPStatus = status
	}
	if value := query.Get("travel_rsvp_status"); value != "" {
		status, ok := parseRSVPStatus(value)
		if !ok {
			app.badRequestResponse(w, r, errors.New("invalid travel_rsvp_status value"))
			return
		}
		filters.TravelRSVPStatus = status
	}
	if value := query.Get("has_receipts"); value != "" {
		hasReceipts, err := strconv.ParseBool(value)
		if err != nil {
			app.badRequestResponse(w, r, errors.New("has_receipts must be true or false"))
			return
		}
		filters.HasReceipts = &hasReceipts
	}
	if value := query.Get("travel_requested"); value != "" {
		travelRequested, err := strconv.ParseBool(value)
		if err != nil {
			app.badRequestResponse(w, r, errors.New("travel_requested must be true or false"))
			return
		}
		filters.TravelRequested = &travelRequested
	}
	if value := query.Get("checked_in"); value != "" {
		checkedIn, err := strconv.ParseBool(value)
		if err != nil {
			app.badRequestResponse(w, r, errors.New("checked_in must be true or false"))
			return
		}
		filters.CheckedIn = &checkedIn
	}

	// Parse search
	if searchStr := query.Get("search"); searchStr != "" {
		if len(searchStr) < 2 {
			app.badRequestResponse(w, r, errors.New("search must be at least 2 characters"))
			return
		}
		if len(searchStr) > 100 {
			app.badRequestResponse(w, r, errors.New("search must be at most 100 characters"))
			return
		}
		filters.Search = &searchStr
	}

	// Parse limit
	limit := 50
	if limitStr := query.Get("limit"); limitStr != "" {
		parsedLimit, err := strconv.Atoi(limitStr)
		if err != nil || parsedLimit < 1 || parsedLimit > 100 {
			app.badRequestResponse(w, r, errors.New("limit must be between 1 and 100"))
			return
		}
		limit = parsedLimit
	}

	// Parse direction
	direction := store.DirectionForward
	if dirStr := query.Get("direction"); dirStr != "" {
		switch store.PaginationDirection(dirStr) {
		case store.DirectionForward, store.DirectionBackward:
			direction = store.PaginationDirection(dirStr)
		default:
			app.badRequestResponse(w, r, errors.New("direction must be 'forward' or 'backward'"))
			return
		}
	}

	// Parse sort_by
	if sortStr := query.Get("sort_by"); sortStr != "" {
		switch store.ApplicationSortBy(sortStr) {
		case store.SortByCreatedAt, store.SortByAcceptVotes,
			store.SortByRejectVotes, store.SortByWaitlistVotes,
			store.SortByTravelYesVotes:
			filters.SortBy = store.ApplicationSortBy(sortStr)
		default:
			app.badRequestResponse(w, r, errors.New("invalid sort_by value"))
			return
		}
	}

	result, err := app.store.Application.List(r.Context(), filters, cursor, direction, limit)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, result); err != nil {
		app.internalServerError(w, r, err)
	}
}

type SetStatusPayload struct {
	Status store.ApplicationStatus `json:"status" validate:"required,oneof=draft submitted accepted rejected waitlisted"`
}

type SetTravelStatusPayload struct {
	TravelStatus        store.TravelStatus `json:"travel_status" validate:"required,oneof=pending approved rejected"`
	ApprovedAmountCents *int64             `json:"approved_amount_cents,omitempty" validate:"omitempty,gt=0"`
}

type ApplicationResponse struct {
	Application *store.Application `json:"application"`
}

// setApplicationStatus sets the final status on an application
//
//	@Summary		Set application status (Super Admin)
//	@Description	Sets any status on an application. Besides the final decisions (accepted, rejected, waitlisted), a super admin can move it back to submitted, or to draft to reopen it so the hacker can edit and resubmit. A new decision reaches the hacker with the next decision release; moving back to submitted or draft takes away the decision they could see immediately.
//	@Tags			superadmin/applications
//	@Accept			json
//	@Produce		json
//	@Param			applicationID	path		string				true	"Application ID"
//	@Param			status			body		SetStatusPayload	true	"New status"
//	@Success		200				{object}	ApplicationResponse
//	@Failure		400				{object}	object{error=string}
//	@Failure		401				{object}	object{error=string}
//	@Failure		403				{object}	object{error=string}
//	@Failure		404				{object}	object{error=string}
//	@Failure		500				{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/applications/{applicationID}/status [patch]
func (app *application) setApplicationStatus(w http.ResponseWriter, r *http.Request) {
	applicationID := chi.URLParam(r, "applicationID")
	if applicationID == "" {
		app.badRequestResponse(w, r, errors.New("application ID is required"))
		return
	}

	var payload SetStatusPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	application, err := app.store.Application.SetStatus(r.Context(), applicationID, payload.Status)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, errors.New("application not found"))
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, ApplicationResponse{Application: application}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// setApplicationTravelStatus sets the travel reimbursement decision on an application
//
//	@Summary		Set travel reimbursement status (Super Admin)
//	@Description	Sets the travel reimbursement decision (approved, rejected, or back to pending) on an application that requested travel reimbursement. The application must be submitted, accepted, or waitlisted, and the decision is pinned once the hacker submits their travel RSVP — reset the travel RSVP first to change it.
//	@Tags			superadmin/applications
//	@Accept			json
//	@Produce		json
//	@Param			applicationID	path		string					true	"Application ID"
//	@Param			travel_status	body		SetTravelStatusPayload	true	"New travel status"
//	@Success		200				{object}	ApplicationResponse
//	@Failure		400				{object}	object{error=string}
//	@Failure		401				{object}	object{error=string}
//	@Failure		403				{object}	object{error=string}
//	@Failure		404				{object}	object{error=string}
//	@Failure		409				{object}	object{error=string}	"Travel not requested, application not decidable, or travel RSVP already submitted"
//	@Failure		500				{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/applications/{applicationID}/travel-status [patch]
func (app *application) setApplicationTravelStatus(w http.ResponseWriter, r *http.Request) {
	applicationID := chi.URLParam(r, "applicationID")
	if applicationID == "" {
		app.badRequestResponse(w, r, errors.New("application ID is required"))
		return
	}

	var payload SetTravelStatusPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if payload.TravelStatus == store.TravelApproved && payload.ApprovedAmountCents == nil {
		app.badRequestResponse(w, r, errors.New("approved_amount_cents is required when approving travel"))
		return
	}
	if payload.TravelStatus != store.TravelApproved && payload.ApprovedAmountCents != nil {
		app.badRequestResponse(w, r, errors.New("approved_amount_cents is only allowed when approving travel"))
		return
	}

	application, err := app.store.Application.SetTravelStatus(r.Context(), applicationID, payload.TravelStatus, payload.ApprovedAmountCents)
	if err != nil {
		switch {
		case errors.Is(err, store.ErrNotFound):
			app.notFoundResponse(w, r, errors.New("application not found"))
		case errors.Is(err, store.ErrTravelNotRequested):
			app.conflictResponse(w, r, errors.New("applicant did not request travel reimbursement"))
		case errors.Is(err, store.ErrTravelStatusNotDecidable):
			app.conflictResponse(w, r, errors.New("travel cannot be decided on a draft or rejected application"))
		case errors.Is(err, store.ErrTravelRSVPSubmitted):
			app.conflictResponse(w, r, errors.New("hacker already submitted their travel form; reset it before changing the travel decision"))
		case errors.Is(err, store.ErrConflict):
			app.conflictResponse(w, r, errors.New("travel status changed concurrently, try again"))
		default:
			app.internalServerError(w, r, err)
		}
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, ApplicationResponse{Application: application}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// getApplication returns a single application by ID with embedded schema
//
//	@Summary		Get application by ID (Admin)
//	@Description	Returns a single application by its ID with embedded application schema
//	@Tags			admin/applications
//	@Produce		json
//	@Param			applicationID	path		string	true	"Application ID"
//	@Success		200				{object}	AdminApplicationWithSchema
//	@Failure		400				{object}	object{error=string}
//	@Failure		401				{object}	object{error=string}
//	@Failure		403				{object}	object{error=string}
//	@Failure		404				{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/applications/{applicationID} [get]
func (app *application) getApplication(w http.ResponseWriter, r *http.Request) {
	applicationID := chi.URLParam(r, "applicationID")
	if applicationID == "" {
		app.badRequestResponse(w, r, errors.New("application ID is required"))
		return
	}

	application, err := app.store.Application.GetByID(r.Context(), applicationID)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, errors.New("application not found"))
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	// Fetch schema to embed in response
	schema, err := app.store.Settings.GetApplicationSchema(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	response := AdminApplicationWithSchema{
		Application:       application,
		ApplicationSchema: schema,
		Points:            app.userPoints(r, application.UserID),
	}

	if err := app.jsonResponse(w, http.StatusOK, response); err != nil {
		app.internalServerError(w, r, err)
	}
}
