package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/hackutd/harp/internal/mailer"
	"github.com/hackutd/harp/internal/store"
)

// Hardware lending. Hackers who pass the directory's RSVP rule browse the
// inventory; once scanned in, and while a super admin has requests open, they
// ask for hardware for their team. Organizers approve (a one-hour hold),
// check it out against a driver's license, and take it back.

const (
	// hardwareMaxTeamSize counts the requester.
	hardwareMaxTeamSize = 4
	// hardwareMaxOpenRequests caps the pending or held requests a hacker can
	// be on at once, so one team can't flood the desk's queue.
	hardwareMaxOpenRequests = 3
	// hardwareRequestsURL is the team's requests page, hardware and prints.
	hardwareRequestsURL = "/app/hardware/requests"
	// hardwareLapseSweepInterval is how often lapsed holds are looked for.
	hardwareLapseSweepInterval = time.Minute
)

// HardwareItemView is an item as the portal shows it.
type HardwareItemView struct {
	store.HardwareItem
	Available int    `json:"available"`
	PhotoURL  string `json:"photo_url"`
}

func hardwareItemView(i store.HardwareItem) HardwareItemView {
	v := HardwareItemView{HardwareItem: i, Available: i.Available()}
	if i.HasPhoto {
		v.PhotoURL = fmt.Sprintf("/v1/hardware/items/%s/photo?v=%s", i.ID, logoVersion(i.UpdatedAt))
	}
	return v
}

func hardwareItemViews(items []store.HardwareItem) []HardwareItemView {
	views := make([]HardwareItemView, len(items))
	for i, item := range items {
		views[i] = hardwareItemView(item)
	}
	return views
}

type HardwareMemberView struct {
	store.HardwareRequestMember
	PhotoURL *string `json:"photo_url,omitempty"`
}

// HardwareRequestView is a request with its team. Organizers see the desk's
// notes and each member's photo, to match faces to the license.
type HardwareRequestView struct {
	store.HardwareRequest
	Members []HardwareMemberView `json:"members"`
}

func (app *application) hardwareRequestView(ctx context.Context, req store.HardwareRequest, staff bool) HardwareRequestView {
	v := HardwareRequestView{HardwareRequest: req, Members: make([]HardwareMemberView, len(req.Members))}
	for i, m := range req.Members {
		v.Members[i] = HardwareMemberView{HardwareRequestMember: m}
		if staff {
			v.Members[i].PhotoURL = app.photoURL(ctx, m.PhotoPath, m.ProfilePictureURL)
		}
	}
	if !staff {
		v.DecidedByEmail, v.CheckedOutByEmail = nil, nil
		v.LicenseSlot, v.CheckoutNotes, v.ReturnNotes = "", "", ""
	}
	return v
}

func (app *application) hardwareRequestViews(ctx context.Context, reqs []store.HardwareRequest, staff bool) []HardwareRequestView {
	views := make([]HardwareRequestView, len(reqs))
	for i, req := range reqs {
		views[i] = app.hardwareRequestView(ctx, req, staff)
	}
	return views
}

type HardwareLinePayload struct {
	ItemID   string `json:"item_id" validate:"required,uuid"`
	Quantity int    `json:"quantity" validate:"min=0,max=1000"`
}

// hardwareLines merges repeated items and drops zero quantities.
func hardwareLines(in []HardwareLinePayload) []store.HardwareLineQuantity {
	index := map[string]int{}
	lines := []store.HardwareLineQuantity{}
	for _, l := range in {
		if l.Quantity == 0 {
			continue
		}
		if i, ok := index[l.ItemID]; ok {
			lines[i].Quantity += l.Quantity
			continue
		}
		index[l.ItemID] = len(lines)
		lines = append(lines, store.HardwareLineQuantity{ItemID: l.ItemID, Quantity: l.Quantity})
	}
	return lines
}

// hardwareStoreError maps the hardware store's refusals onto responses.
func (app *application) hardwareStoreError(w http.ResponseWriter, r *http.Request, err error) {
	var stock *store.HardwareStockError
	var overReturn *store.HardwareOverReturnError
	switch {
	case errors.As(err, &stock), errors.Is(err, store.ErrHardwareRequestState):
		app.conflictResponse(w, r, err)
	case errors.As(err, &overReturn), errors.Is(err, store.ErrHardwareUnknownItem), errors.Is(err, store.ErrHardwareNotRequested),
		errors.Is(err, store.ErrHardwareLicenseHolder), errors.Is(err, store.ErrHardwareNotOnRequest),
		errors.Is(err, store.ErrHardwareConsumableReturn):
		app.badRequestResponse(w, r, err)
	case errors.Is(err, store.ErrNotFound):
		app.notFoundResponse(w, r, err)
	default:
		app.internalServerError(w, r, err)
	}
}

// requireHardwareAccess admits organizers and hackers who pass the directory's
// RSVP rule, returning the caller's standing. Everyone else gets 403 with the
// reason: the RSVP rule is already shown to the hacker on their dashboard, so
// naming it here gives nothing away and spares them a guess.
func (app *application) requireHardwareAccess(w http.ResponseWriter, r *http.Request) (*store.User, store.HardwareEligibility, bool) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return nil, store.HardwareEligibility{}, false
	}
	elig, err := app.store.Hardware.Eligibility(r.Context(), user.ID)
	if err != nil {
		app.internalServerError(w, r, err)
		return nil, elig, false
	}
	if !isOrganizer(user) && (user.Role != store.RoleHacker || !elig.Member) {
		app.forbiddenMessageResponse(w, r, errors.New("hardware opens once your RSVP is confirmed"))
		return nil, elig, false
	}
	return user, elig, true
}

type HardwarePageResponse struct {
	Items    []HardwareItemView             `json:"items"`
	Requests []HardwareRequestView          `json:"requests"`
	Schema   []store.ApplicationSchemaField `json:"schema"`
	// RequestsOpen and CheckedIn both have to hold to file a request.
	RequestsOpen bool `json:"requests_open"`
	CheckedIn    bool `json:"checked_in"`
	MaxTeamSize  int  `json:"max_team_size"`
	// MaxOpenRequests caps the pending or approved requests a hacker can be on.
	MaxOpenRequests int `json:"max_open_requests"`
}

// getHardwarePageHandler returns the hardware page in one call.
//
//	@Summary		Get hardware page
//	@Description	The visible inventory with what's left of each item, the request form, the caller's team requests, and whether they can file one (requests open and checked in). For hackers with a confirmed RSVP, and organizers.
//	@Tags			hardware
//	@Produce		json
//	@Success		200	{object}	HardwarePageResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/hardware [get]
func (app *application) getHardwarePageHandler(w http.ResponseWriter, r *http.Request) {
	user, elig, ok := app.requireHardwareAccess(w, r)
	if !ok {
		return
	}

	items, err := app.store.Hardware.ListItems(r.Context(), false)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	requests, err := app.store.Hardware.ListForUser(r.Context(), user.ID)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	fullSchema, err := app.store.Settings.GetHardwareRequestSchema(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	schema, _ := applicantFields(fullSchema)
	open, err := app.store.Settings.GetHardwareRequestsEnabled(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, HardwarePageResponse{
		Items:           hardwareItemViews(items),
		Requests:        app.hardwareRequestViews(r.Context(), requests, false),
		Schema:          schema,
		RequestsOpen:    open,
		CheckedIn:       elig.CheckedIn,
		MaxTeamSize:     hardwareMaxTeamSize,
		MaxOpenRequests: hardwareMaxOpenRequests,
	}); err != nil {
		app.internalServerError(w, r, err)
	}
}

type CreateHardwareRequestPayload struct {
	Items []HardwareLinePayload `json:"items" validate:"required,min=1,max=50,dive"`
	// TeamEmails are the teammates; the caller is always on the team.
	TeamEmails []string        `json:"team_emails" validate:"max=10,dive,required,email,max=254"`
	Responses  json.RawMessage `json:"responses" swaggertype:"object"`
}

type HardwareRequestResponse struct {
	Request HardwareRequestView `json:"request"`
}

// createHardwareRequestHandler files a hardware request for the caller's team.
//
//	@Summary		Request hardware
//	@Description	Files a pending request for the caller and up to three teammates. Every teammate email must belong to a hacker with a confirmed RSVP. The caller must be checked in and requests must be open. Answers are checked against the request form.
//	@Tags			hardware
//	@Accept			json
//	@Produce		json
//	@Param			request	body		CreateHardwareRequestPayload	true	"Items, teammates and answers"
//	@Success		201		{object}	HardwareRequestResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}	"Requests closed, or the caller isn't checked in; the message says which"
//	@Failure		409		{object}	object{error=string}	"The caller already has the most open requests allowed"
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/hardware/requests [post]
func (app *application) createHardwareRequestHandler(w http.ResponseWriter, r *http.Request) {
	user, elig, ok := app.requireHardwareAccess(w, r)
	if !ok {
		return
	}
	open, err := app.store.Settings.GetHardwareRequestsEnabled(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	// Each refusal names its reason: the page's own banner may be stale by
	// the time the team sends, and "forbidden" would leave them guessing.
	if !open {
		app.forbiddenMessageResponse(w, r, errors.New("hardware requests aren't open right now"))
		return
	}
	if !elig.CheckedIn {
		app.forbiddenMessageResponse(w, r, errors.New("check in at the event before requesting hardware"))
		return
	}
	openCount, err := app.store.Hardware.CountOpenForUser(r.Context(), user.ID)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if openCount >= hardwareMaxOpenRequests {
		app.conflictResponse(w, r, fmt.Errorf("you're already on %d requests waiting on the desk; cancel one or wait for a decision", openCount))
		return
	}

	var req CreateHardwareRequestPayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.Struct(req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	lines := hardwareLines(req.Items)
	if len(lines) == 0 {
		app.badRequestResponse(w, r, errors.New("pick at least one item"))
		return
	}

	memberIDs, _, ok := app.resolveTeam(w, r, user, req.TeamEmails)
	if !ok {
		return
	}

	fullSchema, err := app.store.Settings.GetHardwareRequestSchema(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	schema, _ := applicantFields(fullSchema)
	responses := map[string]interface{}{}
	if len(req.Responses) > 0 {
		if err := json.Unmarshal(req.Responses, &responses); err != nil {
			app.badRequestResponse(w, r, errors.New("responses must be a JSON object"))
			return
		}
	}
	if validationErrors := validateResponses(schema, responses, finalValidation); len(validationErrors) > 0 {
		app.validationErrorResponse(w, r, validationErrors)
		return
	}
	stored, err := json.Marshal(responses)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	created, err := app.store.Hardware.CreateRequest(r.Context(), user.ID, memberIDs, lines, stored)
	if err != nil {
		app.hardwareStoreError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusCreated, HardwareRequestResponse{
		Request: app.hardwareRequestView(r.Context(), *created, false),
	}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// resolveTeam turns the teammate emails on a hardware or print request into
// user ids, the caller first, with each member's email alongside. Every
// teammate must be a hacker passing the directory's RSVP rule; otherwise it
// answers 400 naming the email at fault and reports false.
func (app *application) resolveTeam(w http.ResponseWriter, r *http.Request, user *store.User, teamEmails []string) ([]string, []string, bool) {
	emails := []string{}
	seen := map[string]bool{strings.ToLower(user.Email): true}
	for _, e := range teamEmails {
		e = strings.ToLower(strings.TrimSpace(e))
		if !seen[e] {
			seen[e] = true
			emails = append(emails, e)
		}
	}
	if len(emails) > hardwareMaxTeamSize-1 {
		app.badRequestResponse(w, r, fmt.Errorf("a team has at most %d people", hardwareMaxTeamSize))
		return nil, nil, false
	}
	memberIDs, memberEmails := []string{user.ID}, []string{user.Email}
	if len(emails) == 0 {
		return memberIDs, memberEmails, true
	}
	team, err := app.store.Hardware.ResolveTeam(r.Context(), emails)
	if err != nil {
		app.internalServerError(w, r, err)
		return nil, nil, false
	}
	byEmail := make(map[string]store.HardwareTeamMember, len(team))
	for _, m := range team {
		byEmail[strings.ToLower(m.Email)] = m
	}
	for _, e := range emails {
		m, found := byEmail[e]
		switch {
		case !found:
			app.badRequestResponse(w, r, fmt.Errorf("%s doesn't have a Harp account", e))
			return nil, nil, false
		case m.Role != store.RoleHacker || !m.Member:
			app.badRequestResponse(w, r, fmt.Errorf("%s isn't a hacker with a confirmed RSVP", e))
			return nil, nil, false
		}
		memberIDs = append(memberIDs, m.UserID)
		memberEmails = append(memberEmails, m.Email)
	}
	return memberIDs, memberEmails, true
}

// cancelHardwareRequestHandler withdraws a request before pickup.
//
//	@Summary		Cancel a hardware request
//	@Description	Any team member can withdraw a pending request or give up an approved hold before pickup. 404 unless the caller is on the team.
//	@Tags			hardware
//	@Produce		json
//	@Param			requestID	path		string	true	"Request ID"
//	@Success		200			{object}	HardwareRequestResponse
//	@Failure		401			{object}	object{error=string}
//	@Failure		404			{object}	object{error=string}
//	@Failure		409			{object}	object{error=string}	"Already picked up or closed"
//	@Failure		500			{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/hardware/requests/{requestID}/cancel [post]
func (app *application) cancelHardwareRequestHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}
	cancelled, err := app.store.Hardware.Cancel(r.Context(), chi.URLParam(r, "requestID"), user.ID)
	if err != nil {
		app.hardwareStoreError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusOK, HardwareRequestResponse{
		Request: app.hardwareRequestView(r.Context(), *cancelled, false),
	}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// getHardwarePhotoHandler serves an item's photo.
//
//	@Summary		Get a hardware item's photo
//	@Description	The photo's bytes, cached as immutable when ?v matches the current version. Any signed-in user.
//	@Tags			hardware
//	@Produce		image/png
//	@Produce		image/jpeg
//	@Produce		image/webp
//	@Produce		image/gif
//	@Param			itemID	path	string	true	"Item ID"
//	@Param			v		query	string	false	"Photo version"
//	@Success		200		{file}	binary
//	@Success		304
//	@Failure		404	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/hardware/items/{itemID}/photo [get]
func (app *application) getHardwarePhotoHandler(w http.ResponseWriter, r *http.Request) {
	item, err := app.store.Hardware.GetItem(r.Context(), chi.URLParam(r, "itemID"))
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, err)
			return
		}
		app.internalServerError(w, r, err)
		return
	}
	app.serveLogo(w, r, item.PhotoData, item.PhotoContentType, item.UpdatedAt)
}

// hardwarePushTTL: a pickup notice is moot once the hold lapses.
const hardwarePushTTL = store.HardwarePickupWindow

// hardwareRequestURL opens the team's requests page on one request's card.
func hardwareRequestURL(id string) string {
	return hardwareRequestsURL + "?request=" + id
}

// hardwareLocalClock formats t in the organizer's local time; offsetMinutes is
// their UTC offset, so the pickup time reads in the venue's time.
func hardwareLocalClock(t time.Time, offsetMinutes int) string {
	return t.In(time.FixedZone("", offsetMinutes*60)).Format("3:04 PM")
}

// notifyHardwareHoldChanged tells every teammate, in their feed and by push
// only, that a hold they already heard about was adjusted. No email: the team
// is at the event and a changed quantity doesn't warrant another one.
func (app *application) notifyHardwareHoldChanged(ctx context.Context, req *store.HardwareRequest, offsetMinutes int) {
	body := "The desk changed what's held for you. Open Harp to see the new list."
	if req.PickupBy != nil {
		body += " Pick it up by " + hardwareLocalClock(*req.PickupBy, offsetMinutes) + "."
	}
	for _, m := range req.Members {
		app.notifyUser(ctx, m.UserID, "Your hardware hold changed", body, hardwareRequestURL(req.ID), hardwarePushTTL)
	}
}

// notifyHardwareDecision tells every teammate, in their feed, by push and by
// email. offsetMinutes is the deciding organizer's UTC offset, so the pickup
// time reads in the venue's local time.
func (app *application) notifyHardwareDecision(ctx context.Context, req *store.HardwareRequest, approved bool, offsetMinutes int) {
	data := mailer.TemplateData{Note: req.DecisionNote}
	title, body := "Hardware request not approved", "Open Harp for details."
	if req.DecisionNote != "" {
		body = req.DecisionNote
	}
	if approved && req.PickupBy != nil {
		data.PickupBy = hardwareLocalClock(*req.PickupBy, offsetMinutes)
		for _, l := range req.Lines {
			if l.Approved > 0 {
				data.Hardware = append(data.Hardware, mailer.HardwareLine{Name: l.Name, Quantity: l.Approved})
			}
		}
		title = "Your hardware is ready"
		body = "Pick it up at the hardware desk by " + data.PickupBy + " and bring a driver's license."
	}

	for _, m := range req.Members {
		app.notifyUser(ctx, m.UserID, title, body, hardwareRequestURL(req.ID), hardwarePushTTL)
		name := ""
		if m.FirstName != nil {
			name = *m.FirstName
		}
		app.backgroundJobs.Add(1)
		go func() {
			defer app.backgroundJobs.Done()
			if err := app.mailer.SendHardwareDecisionEmail(m.Email, name, approved, data); err != nil {
				app.logger.Errorw("failed to send hardware decision email", "error", err, "user_id", m.UserID)
			}
		}()
	}
}

// runHardwareLapseSweeper tells teams when their pickup window has passed.
// Expiry is computed at read time, so without this nobody would hear about it
// until they next opened the page. Runs on every instance; the claim is one
// statement, so they can't tell the same team twice.
func (app *application) runHardwareLapseSweeper(ctx context.Context) {
	ticker := time.NewTicker(hardwareLapseSweepInterval)
	defer ticker.Stop()
	app.sweepLapsedHardwareHolds(ctx)
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			app.sweepLapsedHardwareHolds(ctx)
		}
	}
}

func (app *application) sweepLapsedHardwareHolds(ctx context.Context) {
	lapsed, err := app.store.Hardware.ClaimLapsedHolds(ctx)
	if err != nil {
		app.logger.Errorw("failed to claim lapsed hardware holds", "error", err)
		return
	}
	for _, req := range lapsed {
		body := "Nobody picked it up in time, so the hold lapsed. Ask at the hardware desk; it may still be there."
		for _, m := range req.Members {
			app.notifyUser(ctx, m.UserID, "Your hardware hold lapsed", body, hardwareRequestURL(req.ID), hardwarePushTTL)
		}
	}
}
