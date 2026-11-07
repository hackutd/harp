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

// Sponsor codes. Super admins load a sponsor's codes (Lovable credits,
// NVIDIA codes) into a pool. Checked-in hackers get one from the dashboard:
// at once for an instant pool, or by sending its form for organizers to
// approve. A per-team pool gives one code per team, which everyone on the
// team sees. Nobody can claim or request until a super admin opens codes
// (codes_enabled), usually when hacking starts.

const (
	codePushTTL = 24 * time.Hour
	// codesURL is the dashboard, where the code cards live.
	codesURL = "/app"
	// codeImportMax bounds one upload.
	codeImportMax = 10000
	codeMaxLen    = 64
)

// CodeRequestStatusView is a hacker's view of their latest request.
type CodeRequestStatusView struct {
	ID        string                  `json:"id"`
	Status    store.CodeRequestStatus `json:"status"`
	Note      string                  `json:"note"`
	CreatedAt time.Time               `json:"created_at"`
}

// CodePoolView is one sponsor's code card on a hacker's dashboard.
type CodePoolView struct {
	SponsorID     string                         `json:"sponsor_id"`
	SponsorName   string                         `json:"sponsor_name"`
	LogoURL       string                         `json:"logo_url"`
	PerTeam       bool                           `json:"per_team"`
	NeedsApproval bool                           `json:"needs_approval"`
	Title         string                         `json:"title"`
	Description   string                         `json:"description"`
	LinkURL       string                         `json:"link_url"`
	Schema        []store.ApplicationSchemaField `json:"schema"`
	// Available is whether any codes are left to give.
	Available bool `json:"available"`
	// Code is the caller's, or their team's for a per-team pool.
	Code    *string                `json:"code"`
	Request *CodeRequestStatusView `json:"request"`
}

type CodesResponse struct {
	// Pools is empty until the caller is checked in.
	Pools     []CodePoolView `json:"pools"`
	CheckedIn bool           `json:"checked_in"`
	// Open is whether codes can be claimed or requested yet. Until a super
	// admin opens them, cards say they're available when hacking starts.
	Open bool `json:"open"`
	// Preview marks read-only sponsor cards for super admins.
	Preview bool `json:"preview"`
}

// requireCodeAccess admits checked-in hackers. A hacker who isn't checked in
// gets checkedIn false rather than a refusal, so the dashboard can just show
// nothing.
func (app *application) requireCodeAccess(w http.ResponseWriter, r *http.Request) (*store.User, bool, bool) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return nil, false, false
	}
	// Super admins can view read-only cards without checking in; no other organizer
	// or sponsor sees them.
	if user.Role == store.RoleSuperAdmin {
		return user, true, true
	}
	if user.Role != store.RoleHacker {
		app.forbiddenMessageResponse(w, r, errors.New("sponsor codes are for hackers"))
		return nil, false, false
	}
	elig, err := app.store.Hardware.Eligibility(r.Context(), user.ID)
	if err != nil {
		app.internalServerError(w, r, err)
		return nil, false, false
	}
	return user, elig.CheckedIn, true
}

func (app *application) codesResponse(ctx context.Context, user *store.User) (CodesResponse, error) {
	resp := CodesResponse{Pools: []CodePoolView{}, CheckedIn: true, Preview: user.Role == store.RoleSuperAdmin}
	open, err := app.store.Settings.GetCodesEnabled(ctx)
	if err != nil {
		return resp, err
	}
	resp.Open = open
	var teamID *string
	team, err := app.store.Teams.GetForUser(ctx, user.ID)
	switch {
	case err == nil:
		teamID = &team.ID
	case !errors.Is(err, store.ErrNotFound):
		return resp, err
	}
	pools, err := app.store.Codes.ListPools(ctx)
	if err != nil {
		return resp, err
	}
	held, err := app.store.Codes.HeldCodes(ctx, user.ID, teamID)
	if err != nil {
		return resp, err
	}
	latest, err := app.store.Codes.LatestRequests(ctx, user.ID, teamID)
	if err != nil {
		return resp, err
	}
	for _, p := range pools {
		v := CodePoolView{
			SponsorID:     p.SponsorID,
			SponsorName:   p.SponsorName,
			LogoURL:       app.publicLogoURL("sponsors", p.SponsorID, p.SponsorHasLogo, p.SponsorUpdatedAt),
			PerTeam:       p.PerTeam,
			NeedsApproval: p.NeedsApproval,
			Title:         p.Title,
			Description:   p.Description,
			LinkURL:       p.LinkURL,
			Schema:        []store.ApplicationSchemaField{},
			Available:     p.Total > p.Claimed,
		}
		if p.NeedsApproval {
			v.Schema, _ = applicantFields(p.RequestSchema)
		}
		if code, ok := held[p.SponsorID]; ok && !resp.Preview {
			v.Code = &code
		}
		if req, ok := latest[p.SponsorID]; ok && !resp.Preview {
			v.Request = &CodeRequestStatusView{ID: req.ID, Status: req.Status, Note: req.Note, CreatedAt: req.CreatedAt}
		}
		resp.Pools = append(resp.Pools, v)
	}
	return resp, nil
}

func (app *application) writeCodes(w http.ResponseWriter, r *http.Request, user *store.User, status int) {
	resp, err := app.codesResponse(r.Context(), user)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, status, resp); err != nil {
		app.internalServerError(w, r, err)
	}
}

// codeStoreError maps the code store's refusals onto responses.
func (app *application) codeStoreError(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, store.ErrCodesExhausted), errors.Is(err, store.ErrCodeAlreadyHeld),
		errors.Is(err, store.ErrCodeRequestPending), errors.Is(err, store.ErrCodeRequestState),
		errors.Is(err, store.ErrCodePoolInUse), errors.Is(err, store.ErrCodePoolOwnerFixed):
		app.conflictResponse(w, r, err)
	case errors.Is(err, store.ErrConflict):
		app.conflictResponse(w, r, errors.New("this sponsor already has a code pool"))
	case errors.Is(err, store.ErrNotFound):
		app.notFoundResponse(w, r, err)
	default:
		app.internalServerError(w, r, err)
	}
}

// getCodesHandler returns the caller's sponsor code cards.
//
//	@Summary		Get my sponsor codes
//	@Description	Each sponsor's code pool as the caller sees it: whether codes are left, the caller's (or their team's) code, their latest request, and the request form. Empty until the caller is checked in. open is false until a super admin opens codes; cards still show, but nothing can be claimed or requested. A super admin sees every card as if checked in (preview true) and cannot claim or request codes.
//	@Tags			codes
//	@Produce		json
//	@Success		200	{object}	CodesResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/codes [get]
func (app *application) getCodesHandler(w http.ResponseWriter, r *http.Request) {
	user, checkedIn, ok := app.requireCodeAccess(w, r)
	if !ok {
		return
	}
	if !checkedIn {
		if err := app.jsonResponse(w, http.StatusOK, CodesResponse{Pools: []CodePoolView{}}); err != nil {
			app.internalServerError(w, r, err)
		}
		return
	}
	app.writeCodes(w, r, user, http.StatusOK)
}

// codePoolForHacker loads a pool for a checked-in hacker's claim or request.
func (app *application) codePoolForHacker(w http.ResponseWriter, r *http.Request) (*store.User, *store.CodePool, bool) {
	user, checkedIn, ok := app.requireCodeAccess(w, r)
	if !ok {
		return nil, nil, false
	}
	if user.Role != store.RoleHacker {
		app.forbiddenMessageResponse(w, r, errors.New("super admin previews are read-only; only hackers can claim or request codes"))
		return nil, nil, false
	}
	if !checkedIn {
		app.forbiddenMessageResponse(w, r, errors.New("check in at the event first"))
		return nil, nil, false
	}
	open, err := app.store.Settings.GetCodesEnabled(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return nil, nil, false
	}
	if !open {
		app.forbiddenMessageResponse(w, r, errors.New("sponsor codes are available when hacking starts"))
		return nil, nil, false
	}
	pool, err := app.store.Codes.GetPool(r.Context(), chi.URLParam(r, "sponsorID"))
	if err != nil {
		app.codeStoreError(w, r, err)
		return nil, nil, false
	}
	return user, pool, true
}

// claimCodeHandler hands the caller a code from an instant pool.
//
//	@Summary		Claim a sponsor code
//	@Description	Gives the caller (or their team, for a per-team pool) a code from a pool that needs no approval, first come first served. Claiming again returns the same code. The caller must be checked in, and codes must be open.
//	@Tags			codes
//	@Produce		json
//	@Param			sponsorID	path		string	true	"Sponsor ID"
//	@Success		200			{object}	CodesResponse
//	@Failure		400			{object}	object{error=string}	"The pool needs a request"
//	@Failure		401			{object}	object{error=string}
//	@Failure		403			{object}	object{error=string}	"Not checked in, or codes aren't open yet"
//	@Failure		404			{object}	object{error=string}
//	@Failure		409			{object}	object{error=string}	"All codes have been claimed"
//	@Failure		500			{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/codes/{sponsorID}/claim [post]
func (app *application) claimCodeHandler(w http.ResponseWriter, r *http.Request) {
	user, pool, ok := app.codePoolForHacker(w, r)
	if !ok {
		return
	}
	if pool.NeedsApproval {
		app.badRequestResponse(w, r, errors.New("this code needs a request"))
		return
	}
	owner := store.CodeOwner{UserID: &user.ID}
	if pool.PerTeam && user.Role == store.RoleHacker {
		team, err := app.ensureTeam(r.Context(), user)
		if err != nil {
			app.teamStoreError(w, r, err)
			return
		}
		owner = store.CodeOwner{TeamID: &team.ID}
	}
	if _, err := app.store.Codes.Claim(r.Context(), pool.SponsorID, owner); err != nil {
		app.codeStoreError(w, r, err)
		return
	}
	app.writeCodes(w, r, user, http.StatusOK)
}

type CodeRequestPayload struct {
	Responses json.RawMessage `json:"responses" swaggertype:"object"`
}

// requestCodeHandler sends a pool's form to the organizers.
//
//	@Summary		Request a sponsor code
//	@Description	Sends the pool's form for organizers to approve, for the caller's team (one of their own if they have none) in a per-team pool. Refused while the team holds a code or has a request waiting. The caller must be checked in, and codes must be open.
//	@Tags			codes
//	@Accept			json
//	@Produce		json
//	@Param			sponsorID	path		string				true	"Sponsor ID"
//	@Param			request		body		CodeRequestPayload	true	"Form answers"
//	@Success		201			{object}	CodesResponse
//	@Failure		400			{object}	object{error=string}
//	@Failure		401			{object}	object{error=string}
//	@Failure		403			{object}	object{error=string}	"Not checked in, or codes aren't open yet"
//	@Failure		404			{object}	object{error=string}
//	@Failure		409			{object}	object{error=string}	"Already holds a code, or a request is waiting"
//	@Failure		500			{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/codes/{sponsorID}/requests [post]
func (app *application) requestCodeHandler(w http.ResponseWriter, r *http.Request) {
	user, pool, ok := app.codePoolForHacker(w, r)
	if !ok {
		return
	}
	if !pool.NeedsApproval {
		app.badRequestResponse(w, r, errors.New("this code needs no request; claim it"))
		return
	}
	var req CodeRequestPayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	schema, _ := applicantFields(pool.RequestSchema)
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

	var teamID *string
	memberIDs := []string{user.ID}
	if pool.PerTeam && user.Role == store.RoleHacker {
		team, err := app.ensureTeam(r.Context(), user)
		if err != nil {
			app.teamStoreError(w, r, err)
			return
		}
		teamID, memberIDs = &team.ID, teamMemberIDs(team, user.ID)
	}
	if _, err := app.store.Codes.CreateRequest(r.Context(), pool.SponsorID, user.ID, teamID, memberIDs, stored); err != nil {
		app.codeStoreError(w, r, err)
		return
	}
	app.writeCodes(w, r, user, http.StatusCreated)
}

// CodeRequestView is a request as organizers see it, with member photos to
// match faces.
type CodeRequestView struct {
	store.CodeRequest
	Members []HardwareMemberView `json:"members"`
}

// CodeRequestPoolView is what the queue needs to show a pool's answers.
type CodeRequestPoolView struct {
	SponsorID   string                         `json:"sponsor_id"`
	SponsorName string                         `json:"sponsor_name"`
	Schema      []store.ApplicationSchemaField `json:"schema"`
	Total       int                            `json:"total"`
	Claimed     int                            `json:"claimed"`
}

type CodeRequestsResponse struct {
	Requests []CodeRequestView       `json:"requests"`
	Counts   store.CodeRequestCounts `json:"counts"`
	Pools    []CodeRequestPoolView   `json:"pools"`
}

type CodeRequestResponse struct {
	Request CodeRequestView `json:"request"`
}

// codeRequestView strips the code unless the viewer is a super admin: only
// they handle codes.
func (app *application) codeRequestView(ctx context.Context, req store.CodeRequest, viewer *store.User) CodeRequestView {
	v := CodeRequestView{CodeRequest: req, Members: make([]HardwareMemberView, len(req.Members))}
	for i, m := range req.Members {
		v.Members[i] = HardwareMemberView{HardwareRequestMember: m, PhotoURL: app.photoURL(ctx, m.PhotoPath, m.ProfilePictureURL)}
	}
	if viewer == nil || viewer.Role != store.RoleSuperAdmin {
		v.Code = nil
	}
	return v
}

// listCodeRequestsHandler is the organizers' queue of code requests.
//
//	@Summary		List sponsor code requests (Admin)
//	@Description	One status tab (pending, approved, rejected or all), searched by sponsor, team, or a member's name or email. Each request lists the members who were on another request to the same sponsor (repeat_emails), as a warning. Codes are shown to super admins only.
//	@Tags			admin/codes
//	@Produce		json
//	@Param			status	query		string	false	"pending (default), approved, rejected or all"
//	@Param			q		query		string	false	"Search"
//	@Success		200		{object}	CodeRequestsResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/code-requests [get]
func (app *application) listCodeRequestsHandler(w http.ResponseWriter, r *http.Request) {
	status := r.URL.Query().Get("status")
	if status == "" {
		status = string(store.CodeRequestPending)
	}
	if !store.ValidCodeRequestFilter(status) {
		app.badRequestResponse(w, r, fmt.Errorf("unknown status %q", status))
		return
	}
	requests, err := app.store.Codes.ListRequests(r.Context(), status, r.URL.Query().Get("q"))
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	counts, err := app.store.Codes.CountRequests(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	pools, err := app.store.Codes.ListPools(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	viewer := getUserFromContext(r.Context())
	resp := CodeRequestsResponse{Requests: make([]CodeRequestView, len(requests)), Counts: counts, Pools: []CodeRequestPoolView{}}
	for i, req := range requests {
		resp.Requests[i] = app.codeRequestView(r.Context(), req, viewer)
	}
	for _, p := range pools {
		if p.NeedsApproval {
			resp.Pools = append(resp.Pools, CodeRequestPoolView{
				SponsorID: p.SponsorID, SponsorName: p.SponsorName, Schema: p.RequestSchema, Total: p.Total, Claimed: p.Claimed,
			})
		}
	}
	if err := app.jsonResponse(w, http.StatusOK, resp); err != nil {
		app.internalServerError(w, r, err)
	}
}

type CodeDecisionPayload struct {
	Note string `json:"note" validate:"max=1000"`
}

// decideCodeRequestHandler approves or rejects a code request.
//
//	@Summary		Decide a sponsor code request (Admin)
//	@Description	approve gives the team (or the hacker, for a per-hacker pool) a free code and tells everyone on the request by push, in their feed and by email with the code; reject tells them by push and in their feed. The note goes to the team.
//	@Tags			admin/codes
//	@Accept			json
//	@Produce		json
//	@Param			requestID	path		string				true	"Request ID"
//	@Param			action		path		string				true	"approve or reject"
//	@Param			decision	body		CodeDecisionPayload	false	"Note to the team"
//	@Success		200			{object}	CodeRequestResponse
//	@Failure		400			{object}	object{error=string}
//	@Failure		401			{object}	object{error=string}
//	@Failure		403			{object}	object{error=string}
//	@Failure		404			{object}	object{error=string}
//	@Failure		409			{object}	object{error=string}	"Already decided, no codes left, or the team already holds one"
//	@Failure		500			{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/code-requests/{requestID}/{action} [post]
func (app *application) decideCodeRequestHandler(w http.ResponseWriter, r *http.Request) {
	admin := getUserFromContext(r.Context())
	if admin == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}
	action := chi.URLParam(r, "action")
	if action != "approve" && action != "reject" {
		app.notFoundResponse(w, r, fmt.Errorf("unknown action %q", action))
		return
	}
	var req CodeDecisionPayload
	if r.ContentLength != 0 {
		if err := readJSON(w, r, &req); err != nil {
			app.badRequestResponse(w, r, err)
			return
		}
	}
	if err := Validate.Struct(req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	note := strings.TrimSpace(req.Note)

	id := chi.URLParam(r, "requestID")
	var decided *store.CodeRequest
	var err error
	if action == "approve" {
		decided, err = app.store.Codes.ApproveRequest(r.Context(), id, admin.ID, note)
	} else {
		decided, err = app.store.Codes.RejectRequest(r.Context(), id, admin.ID, note)
	}
	if err != nil {
		app.codeStoreError(w, r, err)
		return
	}
	app.notifyCodeDecision(r.Context(), decided)
	if err := app.jsonResponse(w, http.StatusOK, CodeRequestResponse{Request: app.codeRequestView(r.Context(), *decided, admin)}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// notifyCodeDecision tells everyone on a request. An approval also emails
// them the code: it's the one code email, and the team may not be looking at
// Harp.
func (app *application) notifyCodeDecision(ctx context.Context, req *store.CodeRequest) {
	approved := req.Status == store.CodeRequestApproved
	title, body := "Your "+req.SponsorName+" request wasn't approved", "Open Harp for details."
	if req.Note != "" {
		body = req.Note
	}
	if approved {
		title, body = "Your "+req.SponsorName+" code is here", "Open Harp to see it."
	}
	data := mailer.TemplateData{Sponsor: req.SponsorName, Note: req.Note}
	if req.Code != nil {
		data.Code = *req.Code
	}
	if req.TeamName != nil {
		data.TeamName = *req.TeamName
	}
	if approved {
		if pool, err := app.store.Codes.GetPool(ctx, req.SponsorID); err == nil {
			data.CodeLink = pool.LinkURL
		}
	}
	for _, m := range req.Members {
		app.notifyUser(ctx, m.UserID, title, body, codesURL, codePushTTL)
		if !approved {
			continue
		}
		name := ""
		if m.FirstName != nil {
			name = *m.FirstName
		}
		app.backgroundJobs.Add(1)
		go func() {
			defer app.backgroundJobs.Done()
			if err := app.mailer.SendKeyEmail(m.Email, name, mailer.KeyCodeApproved, data); err != nil {
				app.logger.Errorw("failed to send sponsor code email", "error", err, "user_id", m.UserID)
			}
		}()
	}
}

type CodesEnabledPayload struct {
	Enabled bool `json:"enabled"`
}

// getCodesEnabled returns whether sponsor codes are open.
//
//	@Summary	Get sponsor codes enabled (Super Admin)
//	@Tags		superadmin/settings
//	@Produce	json
//	@Success	200	{object}	CodesEnabledPayload
//	@Failure	401	{object}	object{error=string}
//	@Failure	403	{object}	object{error=string}
//	@Failure	500	{object}	object{error=string}
//	@Security	CookieAuth
//	@Router		/superadmin/settings/codes-enabled [get]
func (app *application) getCodesEnabled(w http.ResponseWriter, r *http.Request) {
	enabled, err := app.store.Settings.GetCodesEnabled(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusOK, CodesEnabledPayload{Enabled: enabled}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// setCodesEnabled opens or closes sponsor codes.
//
//	@Summary		Set sponsor codes enabled (Super Admin)
//	@Description	Opens or closes claiming and requesting sponsor codes for checked-in hackers. Closed by default; until then their cards say codes are available when hacking starts.
//	@Tags			superadmin/settings
//	@Accept			json
//	@Produce		json
//	@Param			payload	body		CodesEnabledPayload	true	"Open or close sponsor codes"
//	@Success		200		{object}	CodesEnabledPayload
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/settings/codes-enabled [put]
func (app *application) setCodesEnabled(w http.ResponseWriter, r *http.Request) {
	var req CodesEnabledPayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := app.store.Settings.SetCodesEnabled(r.Context(), req.Enabled); err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusOK, req); err != nil {
		app.internalServerError(w, r, err)
	}
}

// CodePoolAdminView is a pool on the super admins' Codes page.
type CodePoolAdminView struct {
	store.CodePool
	LogoURL string `json:"logo_url"`
}

type CodePoolsResponse struct {
	Pools []CodePoolAdminView `json:"pools"`
}

type CodePoolResponse struct {
	Pool CodePoolAdminView `json:"pool"`
}

type CodePoolPayload struct {
	SponsorID     string `json:"sponsor_id" validate:"required,uuid"`
	PerTeam       bool   `json:"per_team"`
	NeedsApproval bool   `json:"needs_approval"`
	Title         string `json:"title" validate:"max=120"`
	Description   string `json:"description" validate:"max=1000"`
	LinkURL       string `json:"link_url" validate:"omitempty,url,max=500"`
}

func (app *application) codePoolAdminView(p store.CodePool) CodePoolAdminView {
	return CodePoolAdminView{CodePool: p, LogoURL: app.publicLogoURL("sponsors", p.SponsorID, p.SponsorHasLogo, p.SponsorUpdatedAt)}
}

func (app *application) writeCodePool(w http.ResponseWriter, r *http.Request, sponsorID string, status int) {
	pool, err := app.store.Codes.GetPool(r.Context(), sponsorID)
	if err != nil {
		app.codeStoreError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, status, CodePoolResponse{Pool: app.codePoolAdminView(*pool)}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// listCodePoolsHandler lists every sponsor's code pool.
//
//	@Summary		List code pools (Super Admin)
//	@Description	Every sponsor's code pool, how it gives codes out, and how many codes it holds and has handed out.
//	@Tags			superadmin/codes
//	@Produce		json
//	@Success		200	{object}	CodePoolsResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/code-pools [get]
func (app *application) listCodePoolsHandler(w http.ResponseWriter, r *http.Request) {
	pools, err := app.store.Codes.ListPools(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	views := make([]CodePoolAdminView, len(pools))
	for i, p := range pools {
		views[i] = app.codePoolAdminView(p)
	}
	if err := app.jsonResponse(w, http.StatusOK, CodePoolsResponse{Pools: views}); err != nil {
		app.internalServerError(w, r, err)
	}
}

func (app *application) readCodePool(w http.ResponseWriter, r *http.Request) (*store.CodePool, bool) {
	var req CodePoolPayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return nil, false
	}
	if err := Validate.Struct(req); err != nil {
		app.badRequestResponse(w, r, err)
		return nil, false
	}
	return &store.CodePool{
		SponsorID:     req.SponsorID,
		PerTeam:       req.PerTeam,
		NeedsApproval: req.NeedsApproval,
		Title:         strings.TrimSpace(req.Title),
		Description:   strings.TrimSpace(req.Description),
		LinkURL:       strings.TrimSpace(req.LinkURL),
	}, true
}

// createCodePoolHandler gives a sponsor a code pool.
//
//	@Summary		Create a code pool (Super Admin)
//	@Description	Gives a sponsor a pool: one code per hacker or per team, handed out at once or after organizers approve a request form. Load its codes with POST /superadmin/code-pools/{sponsorID}/codes.
//	@Tags			superadmin/codes
//	@Accept			json
//	@Produce		json
//	@Param			pool	body		CodePoolPayload	true	"Pool"
//	@Success		201		{object}	CodePoolResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		404		{object}	object{error=string}	"No such sponsor"
//	@Failure		409		{object}	object{error=string}	"The sponsor already has a pool"
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/code-pools [post]
func (app *application) createCodePoolHandler(w http.ResponseWriter, r *http.Request) {
	pool, ok := app.readCodePool(w, r)
	if !ok {
		return
	}
	if err := app.store.Codes.CreatePool(r.Context(), pool); err != nil {
		app.codeStoreError(w, r, err)
		return
	}
	app.writeCodePool(w, r, pool.SponsorID, http.StatusCreated)
}

// updateCodePoolHandler changes how a pool gives codes out.
//
//	@Summary	Update a code pool (Super Admin)
//	@Tags		superadmin/codes
//	@Accept		json
//	@Produce	json
//	@Param		sponsorID	path		string			true	"Sponsor ID"
//	@Param		pool		body		CodePoolPayload	true	"Pool"
//	@Success	200			{object}	CodePoolResponse
//	@Failure	400			{object}	object{error=string}
//	@Failure	401			{object}	object{error=string}
//	@Failure	403			{object}	object{error=string}
//	@Failure	404			{object}	object{error=string}
//	@Failure	409			{object}	object{error=string}	"Codes were handed out, so one per hacker or per team is fixed"
//	@Failure	500			{object}	object{error=string}
//	@Security	CookieAuth
//	@Router		/superadmin/code-pools/{sponsorID} [put]
func (app *application) updateCodePoolHandler(w http.ResponseWriter, r *http.Request) {
	pool, ok := app.readCodePool(w, r)
	if !ok {
		return
	}
	pool.SponsorID = chi.URLParam(r, "sponsorID")
	if err := app.store.Codes.UpdatePool(r.Context(), pool); err != nil {
		app.codeStoreError(w, r, err)
		return
	}
	app.writeCodePool(w, r, pool.SponsorID, http.StatusOK)
}

// deleteCodePoolHandler removes a pool nobody has a code from.
//
//	@Summary		Delete a code pool (Super Admin)
//	@Description	Removes a pool with its codes and requests. Refused once any code has been handed out.
//	@Tags			superadmin/codes
//	@Param			sponsorID	path	string	true	"Sponsor ID"
//	@Success		204
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		404	{object}	object{error=string}
//	@Failure		409	{object}	object{error=string}	"Codes have been handed out"
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/code-pools/{sponsorID} [delete]
func (app *application) deleteCodePoolHandler(w http.ResponseWriter, r *http.Request) {
	if err := app.store.Codes.DeletePool(r.Context(), chi.URLParam(r, "sponsorID")); err != nil {
		app.codeStoreError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

type CodePoolSchemaPayload struct {
	Fields []store.ApplicationSchemaField `json:"fields" validate:"dive"`
}

// getCodePoolSchemaHandler returns a pool's request form.
//
//	@Summary	Get a code pool's request form (Super Admin)
//	@Tags		superadmin/codes
//	@Produce	json
//	@Param		sponsorID	path		string	true	"Sponsor ID"
//	@Success	200			{object}	CodePoolSchemaPayload
//	@Failure	401			{object}	object{error=string}
//	@Failure	403			{object}	object{error=string}
//	@Failure	404			{object}	object{error=string}
//	@Failure	500			{object}	object{error=string}
//	@Security	CookieAuth
//	@Router		/superadmin/code-pools/{sponsorID}/schema [get]
func (app *application) getCodePoolSchemaHandler(w http.ResponseWriter, r *http.Request) {
	pool, err := app.store.Codes.GetPool(r.Context(), chi.URLParam(r, "sponsorID"))
	if err != nil {
		app.codeStoreError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusOK, CodePoolSchemaPayload{Fields: pool.RequestSchema}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// updateCodePoolSchemaHandler replaces a pool's request form.
//
//	@Summary	Update a code pool's request form (Super Admin)
//	@Tags		superadmin/codes
//	@Accept		json
//	@Produce	json
//	@Param		sponsorID	path		string					true	"Sponsor ID"
//	@Param		fields		body		CodePoolSchemaPayload	true	"Form questions"
//	@Success	200			{object}	CodePoolSchemaPayload
//	@Failure	400			{object}	object{error=string}
//	@Failure	401			{object}	object{error=string}
//	@Failure	403			{object}	object{error=string}
//	@Failure	404			{object}	object{error=string}
//	@Failure	500			{object}	object{error=string}
//	@Security	CookieAuth
//	@Router		/superadmin/code-pools/{sponsorID}/schema [put]
func (app *application) updateCodePoolSchemaHandler(w http.ResponseWriter, r *http.Request) {
	var req CodePoolSchemaPayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.Struct(req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if _, err := validateSchemaFields(nil, req.Fields); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if req.Fields == nil {
		req.Fields = []store.ApplicationSchemaField{}
	}
	if err := app.store.Codes.UpdatePoolSchema(r.Context(), chi.URLParam(r, "sponsorID"), req.Fields); err != nil {
		app.codeStoreError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusOK, req); err != nil {
		app.internalServerError(w, r, err)
	}
}

type ImportCodesPayload struct {
	Codes []string `json:"codes" validate:"required,min=1"`
}

type ImportCodesResponse struct {
	Added   int `json:"added"`
	Skipped int `json:"skipped"`
}

// importCodesHandler loads codes into a pool.
//
//	@Summary		Add codes to a pool (Super Admin)
//	@Description	Adds pasted or uploaded codes to a sponsor's pool, skipping blanks and ones it already has. At most 10,000 per upload, each at most 64 characters.
//	@Tags			superadmin/codes
//	@Accept			json
//	@Produce		json
//	@Param			sponsorID	path		string				true	"Sponsor ID"
//	@Param			codes		body		ImportCodesPayload	true	"Codes"
//	@Success		200			{object}	ImportCodesResponse
//	@Failure		400			{object}	object{error=string}
//	@Failure		401			{object}	object{error=string}
//	@Failure		403			{object}	object{error=string}
//	@Failure		404			{object}	object{error=string}
//	@Failure		500			{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/code-pools/{sponsorID}/codes [post]
func (app *application) importCodesHandler(w http.ResponseWriter, r *http.Request) {
	var req ImportCodesPayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.Struct(req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	codes := make([]string, 0, len(req.Codes))
	seen := map[string]bool{}
	for _, c := range req.Codes {
		c = strings.TrimSpace(c)
		if c == "" || seen[c] {
			continue
		}
		if len(c) > codeMaxLen {
			app.badRequestResponse(w, r, fmt.Errorf("codes are at most %d characters; %q is longer", codeMaxLen, c[:20]+"…"))
			return
		}
		seen[c] = true
		codes = append(codes, c)
	}
	if len(codes) == 0 {
		app.badRequestResponse(w, r, errors.New("no codes to add"))
		return
	}
	if len(codes) > codeImportMax {
		app.badRequestResponse(w, r, fmt.Errorf("at most %d codes per upload", codeImportMax))
		return
	}
	added, err := app.store.Codes.ImportCodes(r.Context(), chi.URLParam(r, "sponsorID"), codes)
	if err != nil {
		app.codeStoreError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusOK, ImportCodesResponse{Added: added, Skipped: len(req.Codes) - added}); err != nil {
		app.internalServerError(w, r, err)
	}
}
