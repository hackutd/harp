package main

import (
	"archive/zip"
	"context"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/hackutd/harp/internal/store"
)

const (
	// maxSponsorExportRows caps one CSV.
	maxSponsorExportRows = 5000
	// sponsorZipPartSize is how many resumes one zip holds; a sponsor
	// downloads a large pool one part at a time.
	sponsorZipPartSize    = 200
	maxSponsorFilters     = 20
	maxSponsorValues      = 50
	maxSponsorValueLen    = 200
	maxSponsorSearchTerms = 10
	// maxSponsorSelection caps a bulk selection's ids, which ride in the URL.
	maxSponsorSelection = 200
	// sponsorZipPrefetch is how many resumes are opened ahead of the one
	// being written: each GCS open costs a round trip, so overlapping them is
	// what makes a part fast. Bodies stream, so memory stays small.
	sponsorZipPrefetch = 8
	// sponsorZipWriteTimeout replaces the server's 30s WriteTimeout for the
	// resume zip, which streams one object per applicant.
	sponsorZipWriteTimeout = 10 * time.Minute
)

// sponsorView is what the sponsor portal settings let sponsors see: the
// consent field that admits an applicant, the schema fields shown, and the
// priority deadline that marks early applicants, and the select answer that
// means interested in interviews.
type sponsorView struct {
	consentField     string
	fields           []store.ApplicationSchemaField
	byID             map[string]store.ApplicationSchemaField
	priorityDeadline *time.Time
	interestField    string
	interestOption   string
	// onsiteInterviews: the viewer may use the interest filter, which picks
	// out hackers who asked for on-site interviews. True for a super admin.
	onsiteInterviews bool
}

func (app *application) loadSponsorView(r *http.Request) (*sponsorView, error) {
	settings, err := app.store.Settings.GetSponsorPortal(r.Context())
	if err != nil {
		return nil, err
	}
	schema, err := app.store.Settings.GetApplicationSchema(r.Context())
	if err != nil {
		return nil, err
	}
	priorityDeadline, err := app.store.Settings.GetPriorityDeadline(r.Context())
	if err != nil {
		return nil, err
	}

	want := make(map[string]bool, len(settings.VisibleFields))
	for _, id := range settings.VisibleFields {
		want[id] = true
	}
	view := &sponsorView{
		consentField:     settings.ConsentField,
		fields:           []store.ApplicationSchemaField{},
		byID:             map[string]store.ApplicationSchemaField{},
		priorityDeadline: priorityDeadline,
		interestField:    settings.InterestField,
		interestOption:   settings.InterestOption,
		onsiteInterviews: true,
	}
	if access := getSponsorAccessFromContext(r.Context()); access != nil {
		view.onsiteInterviews = access.CanInterviewOnsite()
	}
	for _, f := range schema {
		if want[f.ID] {
			view.fields = append(view.fields, f)
			view.byID[f.ID] = f
		}
	}
	return view, nil
}

// strip drops every answer the sponsor may not see.
func (v *sponsorView) strip(a *store.SponsorApplicant) {
	visible := make(map[string]any, len(v.fields))
	for _, f := range v.fields {
		if value, ok := a.Responses[f.ID]; ok {
			visible[f.ID] = value
		}
	}
	a.Responses = visible
}

// sponsorFilterOp is the only operator each field type accepts.
var sponsorFilterOp = map[string]string{
	"select":       store.SponsorOpIn,
	"multi_select": store.SponsorOpAny,
	"text":         store.SponsorOpContains,
	"textarea":     store.SponsorOpContains,
	"phone":        store.SponsorOpContains,
	"number":       store.SponsorOpRange,
	"checkbox":     store.SponsorOpChecked,
}

// parseSponsorQuery reads search, checked_in, priority, status, and the JSON filters
// param, and rejects any filter on a field the sponsor cannot see or with the
// wrong shape.
func (v *sponsorView) parseSponsorQuery(r *http.Request) (store.SponsorApplicantQuery, error) {
	query := r.URL.Query()
	q := store.SponsorApplicantQuery{ConsentField: v.consentField, SponsorID: sponsorIDFromContext(r.Context())}

	if search := strings.TrimSpace(query.Get("search")); search != "" {
		if len(search) > maxSponsorValueLen {
			return q, errors.New("search is too long")
		}
		q.Search = strings.Fields(search)
		if len(q.Search) > maxSponsorSearchTerms {
			return q, errors.New("search has too many words")
		}
		// Only answers the sponsor can see, or search would reveal hidden ones.
		// Checkboxes are left out: their "true" would match every word "true".
		for _, f := range v.fields {
			if op, ok := sponsorFilterOp[f.Type]; ok && op != store.SponsorOpChecked {
				q.SearchFields = append(q.SearchFields, f.ID)
			}
		}
	}
	if value := query.Get("starred"); value != "" {
		starred, err := strconv.ParseBool(value)
		if err != nil {
			return q, errors.New("starred must be true or false")
		}
		q.StarredOnly = starred
	}
	if value := query.Get("booth"); value != "" {
		booth, err := strconv.ParseBool(value)
		if err != nil {
			return q, errors.New("booth must be true or false")
		}
		q.BoothOnly = booth
	}
	if value := query.Get("viewed"); value != "" {
		viewed, err := strconv.ParseBool(value)
		if err != nil {
			return q, errors.New("viewed must be true or false")
		}
		q.Viewed = &viewed
	}
	if value := query.Get("ids"); value != "" {
		q.IDs = strings.Split(value, ",")
		if len(q.IDs) > maxSponsorSelection {
			return q, fmt.Errorf("select at most %d applicants", maxSponsorSelection)
		}
		for _, id := range q.IDs {
			if err := Validate.Var(id, "uuid"); err != nil {
				return q, errors.New("ids must be application IDs")
			}
		}
	}
	if value := query.Get("checked_in"); value != "" {
		checkedIn, err := strconv.ParseBool(value)
		if err != nil {
			return q, errors.New("checked_in must be true or false")
		}
		q.CheckedIn = &checkedIn
	}
	if value := query.Get("priority"); value != "" {
		priority, err := strconv.ParseBool(value)
		if err != nil {
			return q, errors.New("priority must be true or false")
		}
		q.PriorityOnly = priority
		q.PriorityDeadline = v.priorityDeadline
	}
	if value := query.Get("status"); value != "" {
		switch status := store.ApplicationStatus(value); status {
		case store.StatusSubmitted, store.StatusAccepted, store.StatusWaitlisted, store.StatusRejected:
			q.Status = status
		default:
			return q, errors.New("status must be submitted, accepted, waitlisted or rejected")
		}
	}
	interest := false
	if value := query.Get("interest"); value != "" {
		var err error
		if interest, err = strconv.ParseBool(value); err != nil {
			return q, errors.New("interest must be true or false")
		}
		if interest && v.interestField == "" {
			return q, errors.New("no interest question is set")
		}
		if interest && !v.onsiteInterviews {
			return q, errors.New("on-site interviews are only for Title and Platinum sponsors, or by special offer")
		}
	}

	raw := query.Get("filters")
	if raw == "" {
		return v.withInterest(q, interest), nil
	}
	if err := json.Unmarshal([]byte(raw), &q.Filters); err != nil {
		return q, errors.New("filters must be a JSON array")
	}
	if len(q.Filters) > maxSponsorFilters {
		return q, fmt.Errorf("at most %d filters are allowed", maxSponsorFilters)
	}
	for _, f := range q.Filters {
		field, ok := v.byID[f.Field]
		if !ok {
			return q, fmt.Errorf("cannot filter on field %q", f.Field)
		}
		if op := sponsorFilterOp[field.Type]; op == "" || f.Op != op {
			return q, fmt.Errorf("field %q needs the %q operator", f.Field, sponsorFilterOp[field.Type])
		}
		if len(f.Values) > maxSponsorValues {
			return q, fmt.Errorf("field %q has too many values", f.Field)
		}
		for _, value := range f.Values {
			if value == "" || len(value) > maxSponsorValueLen {
				return q, fmt.Errorf("field %q has an empty or too long value", f.Field)
			}
		}
		switch f.Op {
		case store.SponsorOpIn, store.SponsorOpAny:
			if len(f.Values) == 0 {
				return q, fmt.Errorf("field %q needs at least one value", f.Field)
			}
		case store.SponsorOpContains:
			if len(f.Values) != 1 {
				return q, fmt.Errorf("field %q needs exactly one value", f.Field)
			}
		case store.SponsorOpChecked:
			if len(f.Values) != 1 || (f.Values[0] != "true" && f.Values[0] != "false") {
				return q, fmt.Errorf("field %q needs a true or false value", f.Field)
			}
		case store.SponsorOpRange:
			if f.Min == nil && f.Max == nil {
				return q, fmt.Errorf("field %q needs a min or max", f.Field)
			}
		}
	}
	return v.withInterest(q, interest), nil
}

// withInterest narrows q to the interest answer submitted by the priority
// deadline. It goes in after the filters are checked, since the interest
// question need not be a field sponsors can see.
func (v *sponsorView) withInterest(q store.SponsorApplicantQuery, interest bool) store.SponsorApplicantQuery {
	if interest {
		q.Filters = append(q.Filters, store.SponsorFieldFilter{Field: v.interestField, Op: store.SponsorOpIn, Values: []string{v.interestOption}})
		q.PriorityOnly = true
		q.PriorityDeadline = v.priorityDeadline
	}
	return q
}

type SponsorConfigResponse struct {
	// SponsorName is empty for a super admin previewing the portal.
	SponsorName string `json:"sponsor_name"`
	// SponsorID and SponsorTier are empty for a super admin previewing the portal.
	SponsorID   string `json:"sponsor_id"`
	SponsorTier string `json:"sponsor_tier"`
	// ExpiresAt is nil for a super admin previewing the portal.
	ExpiresAt *time.Time `json:"expires_at"`
	// AccessEmail is set when only this exact address was granted access;
	// AccessDomain when anyone with an address on the domain may sign in.
	// Exactly one is set for a sponsor, neither for a super admin preview.
	AccessEmail       string `json:"access_email"`
	AccessDomain      string `json:"access_domain"`
	ConsentConfigured bool   `json:"consent_configured"`
	// InterestConfigured is true once the organizers pick the interest
	// question, which shows the Interest filter.
	InterestConfigured bool `json:"interest_configured"`
	// OnsiteInterviews is true when this sponsor may interview on site:
	// Title and Platinum, a special offer, or a super admin preview. It
	// gates the interest filter.
	OnsiteInterviews bool                           `json:"onsite_interviews"`
	Fields           []store.ApplicationSchemaField `json:"fields"`
	// PriorityDeadline marks applicants submitted by it as priority; null
	// when the organizers set none, in which case the filter is hidden.
	PriorityDeadline *time.Time `json:"priority_deadline"`
	// ZipPartSize is how many resumes one zip download holds.
	ZipPartSize int `json:"zip_part_size"`
}

// getSponsorConfigHandler returns the fields a sponsor can see and filter on.
//
//	@Summary		Get sponsor portal config (Sponsor)
//	@Description	Returns the sponsor's name, ID and tier, when their access expires, whether it was granted to their email or their whole domain, the application fields they can see and filter on, the priority deadline, whether they may interview on site, and how many resumes one zip holds
//	@Tags			sponsor
//	@Produce		json
//	@Success		200	{object}	SponsorConfigResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/sponsor/config [get]
func (app *application) getSponsorConfigHandler(w http.ResponseWriter, r *http.Request) {
	view, err := app.loadSponsorView(r)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	resp := SponsorConfigResponse{
		ConsentConfigured:  view.consentField != "",
		InterestConfigured: view.interestField != "",
		OnsiteInterviews:   view.onsiteInterviews,
		Fields:             view.fields,
		PriorityDeadline:   view.priorityDeadline,
		ZipPartSize:        sponsorZipPartSize,
	}
	if access := getSponsorAccessFromContext(r.Context()); access != nil {
		resp.SponsorName = access.SponsorName
		resp.SponsorID = access.SponsorID
		resp.SponsorTier = access.SponsorTier
		resp.ExpiresAt = &access.ExpiresAt
		resp.AccessEmail = deref(access.Email)
		resp.AccessDomain = deref(access.Domain)
	}

	if err := app.jsonResponse(w, http.StatusOK, resp); err != nil {
		app.internalServerError(w, r, err)
	}
}

// listSponsorApplicantsHandler pages through consented applicants.
//
//	@Summary		List applicants (Sponsor)
//	@Description	Lists submitted applicants who agreed to share their information with sponsors, newest first. Only the fields chosen in the sponsor portal settings are returned.
//	@Tags			sponsor
//	@Produce		json
//	@Param			cursor		query		string	false	"Pagination cursor"
//	@Param			direction	query		string	false	"Pagination direction: forward (default) or backward"
//	@Param			search		query		string	false	"Words to match against name, email and the visible answers; every word must match"
//	@Param			checked_in	query		bool	false	"Only applicants who have (or have not) checked in"
//	@Param			priority	query		bool	false	"Only applicants who submitted by the priority deadline"
//	@Param			interest	query		bool	false	"Only applicants who gave the interest answer and submitted by the priority deadline"
//	@Param			status		query		string	false	"Only applicants with this review status, released or not"	Enums(submitted, accepted, waitlisted, rejected)
//	@Param			filters		query		string	false	"JSON array of {field, op, values, min, max}"
//	@Param			starred		query		bool	false	"Only applicants the sponsor's team starred"
//	@Param			booth		query		bool	false	"Only applicants who shared their profile at the sponsor's booth"
//	@Param			viewed		query		bool	false	"Only applicants the sponsor's team has (or has not) marked viewed"
//	@Param			ids			query		string	false	"Comma-separated application IDs to narrow to (at most 200)"
//	@Success		200			{object}	store.SponsorApplicantListResult
//	@Failure		400			{object}	object{error=string}
//	@Failure		401			{object}	object{error=string}
//	@Failure		403			{object}	object{error=string}
//	@Failure		500			{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/sponsor/applicants [get]
func (app *application) listSponsorApplicantsHandler(w http.ResponseWriter, r *http.Request) {
	view, err := app.loadSponsorView(r)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	q, err := view.parseSponsorQuery(r)
	if err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	query := r.URL.Query()
	var cursor *store.ApplicationCursor
	if cursorStr := query.Get("cursor"); cursorStr != "" {
		cursor, err = store.DecodeCursor(cursorStr)
		if err != nil {
			app.badRequestResponse(w, r, errors.New("invalid cursor"))
			return
		}
	}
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

	result, err := app.store.Application.ListForSponsor(r.Context(), q, cursor, direction, 50)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	for i := range result.Applicants {
		view.strip(&result.Applicants[i])
	}

	if err := app.jsonResponse(w, http.StatusOK, result); err != nil {
		app.internalServerError(w, r, err)
	}
}

// getSponsorApplicantStatsHandler counts the consented pool for the overview.
//
//	@Summary		Get applicant stats (Sponsor)
//	@Description	Counts every applicant who agreed to share their information with sponsors, how many uploaded a resume, and how many the signed-in sponsor's team has starred and marked viewed
//	@Tags			sponsor
//	@Produce		json
//	@Success		200	{object}	store.SponsorApplicantStats
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/sponsor/applicants/stats [get]
func (app *application) getSponsorApplicantStatsHandler(w http.ResponseWriter, r *http.Request) {
	view, err := app.loadSponsorView(r)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	stats, err := app.store.Application.StatsForSponsor(r.Context(), view.consentField, sponsorIDFromContext(r.Context()))
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusOK, stats); err != nil {
		app.internalServerError(w, r, err)
	}
}

type SponsorApplicantResponse struct {
	Applicant store.SponsorApplicant `json:"applicant"`
}

// loadSponsorApplicant reads one consented applicant, writing the error
// response itself and returning nil when there is none.
func (app *application) loadSponsorApplicant(w http.ResponseWriter, r *http.Request, view *sponsorView) *store.SponsorApplicant {
	id := chi.URLParam(r, "applicationID")
	if err := Validate.Var(id, "required,uuid"); err != nil {
		app.badRequestResponse(w, r, errors.New("invalid application ID"))
		return nil
	}
	applicant, err := app.store.Application.GetForSponsor(r.Context(), id, view.consentField, sponsorIDFromContext(r.Context()))
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, errors.New("applicant not found"))
			return nil
		}
		app.internalServerError(w, r, err)
		return nil
	}
	return applicant
}

// getSponsorApplicantHandler returns one consented applicant.
//
//	@Summary		Get applicant (Sponsor)
//	@Description	Returns one applicant who agreed to share their information with sponsors
//	@Tags			sponsor
//	@Produce		json
//	@Param			applicationID	path		string	true	"Application ID"
//	@Success		200				{object}	SponsorApplicantResponse
//	@Failure		400				{object}	object{error=string}
//	@Failure		401				{object}	object{error=string}
//	@Failure		403				{object}	object{error=string}
//	@Failure		404				{object}	object{error=string}
//	@Failure		500				{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/sponsor/applicants/{applicationID} [get]
func (app *application) getSponsorApplicantHandler(w http.ResponseWriter, r *http.Request) {
	view, err := app.loadSponsorView(r)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	applicant := app.loadSponsorApplicant(w, r, view)
	if applicant == nil {
		return
	}
	view.strip(applicant)

	if err := app.jsonResponse(w, http.StatusOK, SponsorApplicantResponse{Applicant: *applicant}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// getSponsorApplicantResumeURLHandler returns a signed URL for one resume.
//
//	@Summary		Get applicant resume URL (Sponsor)
//	@Description	Returns a short-lived signed URL for a consented applicant's resume
//	@Tags			sponsor
//	@Produce		json
//	@Param			applicationID	path		string	true	"Application ID"
//	@Success		200				{object}	ResumeDownloadURLResponse
//	@Failure		400				{object}	object{error=string}
//	@Failure		401				{object}	object{error=string}
//	@Failure		403				{object}	object{error=string}
//	@Failure		404				{object}	object{error=string}
//	@Failure		500				{object}	object{error=string}
//	@Failure		503				{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/sponsor/applicants/{applicationID}/resume-url [get]
func (app *application) getSponsorApplicantResumeURLHandler(w http.ResponseWriter, r *http.Request) {
	view, err := app.loadSponsorView(r)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	applicant := app.loadSponsorApplicant(w, r, view)
	if applicant == nil {
		return
	}
	if applicant.ResumePath == nil {
		app.notFoundResponse(w, r, errors.New("resume not found"))
		return
	}
	if app.gcsClient == nil {
		writeJSONError(w, http.StatusServiceUnavailable, "resume downloads are not configured")
		return
	}

	downloadURL, err := app.gcsClient.GenerateDownloadURL(r.Context(), *applicant.ResumePath)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	app.logSponsorExport(r, "resume", 1)

	if err := app.jsonResponse(w, http.StatusOK, ResumeDownloadURLResponse{DownloadURL: downloadURL}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// logSponsorExport records who took applicant data out of the portal.
func (app *application) logSponsorExport(r *http.Request, kind string, count int) {
	user := getUserFromContext(r.Context())
	sponsor := ""
	if access := getSponsorAccessFromContext(r.Context()); access != nil {
		sponsor = access.SponsorName
	}
	app.requestLogger(r).Infow("sponsor export",
		"kind", kind, "user_email", user.Email, "sponsor", sponsor, "count", count)
}

// csvCell formats one answer and defuses spreadsheet formulas, since the
// answers are hacker-written and the file is opened in Excel or Sheets.
func csvCell(value any) string {
	var s string
	switch v := value.(type) {
	case nil:
		s = ""
	case string:
		s = v
	case bool:
		s = "No"
		if v {
			s = "Yes"
		}
	case []any:
		parts := make([]string, 0, len(v))
		for _, item := range v {
			parts = append(parts, fmt.Sprint(item))
		}
		s = strings.Join(parts, "; ")
	default:
		s = fmt.Sprint(v)
	}
	if s != "" && strings.ContainsRune("=+-@\t\r", rune(s[0])) {
		s = "'" + s
	}
	return s
}

// exportSponsorApplicantsCSVHandler downloads the filtered applicants as CSV.
//
//	@Summary		Export applicants as CSV (Sponsor)
//	@Description	Downloads every applicant matching the filters (up to 5000) as a CSV file
//	@Tags			sponsor
//	@Produce		text/csv
//	@Param			search		query		string	false	"Words to match against name, email and the visible answers; every word must match"
//	@Param			checked_in	query		bool	false	"Only applicants who have (or have not) checked in"
//	@Param			priority	query		bool	false	"Only applicants who submitted by the priority deadline"
//	@Param			interest	query		bool	false	"Only applicants who gave the interest answer and submitted by the priority deadline"
//	@Param			status		query		string	false	"Only applicants with this review status, released or not"	Enums(submitted, accepted, waitlisted, rejected)
//	@Param			filters		query		string	false	"JSON array of {field, op, values, min, max}"
//	@Param			starred		query		bool	false	"Only applicants the sponsor's team starred"
//	@Param			booth		query		bool	false	"Only applicants who shared their profile at the sponsor's booth"
//	@Param			viewed		query		bool	false	"Only applicants the sponsor's team has (or has not) marked viewed"
//	@Param			ids			query		string	false	"Comma-separated application IDs to narrow to (at most 200)"
//	@Success		200			{file}		file
//	@Failure		400			{object}	object{error=string}
//	@Failure		401			{object}	object{error=string}
//	@Failure		403			{object}	object{error=string}
//	@Failure		500			{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/sponsor/applicants/export.csv [get]
func (app *application) exportSponsorApplicantsCSVHandler(w http.ResponseWriter, r *http.Request) {
	view, err := app.loadSponsorView(r)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	q, err := view.parseSponsorQuery(r)
	if err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	applicants, err := app.store.Application.ListAllForSponsor(r.Context(), q, maxSponsorExportRows)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	app.logSponsorExport(r, "csv", len(applicants))

	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="applicants.csv"`)

	out := csv.NewWriter(w)
	header := []string{"First name", "Last name", "Email", "Checked in", "Has resume"}
	for _, f := range view.fields {
		header = append(header, csvCell(f.Label))
	}
	_ = out.Write(header)
	for _, a := range applicants {
		row := []string{csvCell(deref(a.FirstName)), csvCell(deref(a.LastName)), csvCell(a.Email),
			csvCell(a.CheckedIn), csvCell(a.ResumePath != nil)}
		for _, f := range view.fields {
			row = append(row, csvCell(a.Responses[f.ID]))
		}
		_ = out.Write(row)
	}
	out.Flush()
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

var unsafeFileChars = regexp.MustCompile(`[^A-Za-z0-9]+`)

// resumeFileName is "Last_First_<id prefix>.pdf"; the id keeps namesakes apart.
func resumeFileName(a store.SponsorApplicant) string {
	name := strings.Trim(unsafeFileChars.ReplaceAllString(deref(a.LastName)+"_"+deref(a.FirstName), "_"), "_")
	if name == "" {
		name = "applicant"
	}
	id := a.ID
	if len(id) > 8 {
		id = id[:8]
	}
	return name + "_" + id + ".pdf"
}

// downloadSponsorResumesZipHandler streams one part of the matching resumes
// as a zip.
//
//	@Summary		Download resumes as a zip (Sponsor)
//	@Description	Streams one part of the resumes of the applicants matching the filters as a zip file: 200 resumes per part, oldest application first, so a large pool is downloaded part by part
//	@Tags			sponsor
//	@Produce		application/zip
//	@Param			search		query		string	false	"Words to match against name, email and the visible answers; every word must match"
//	@Param			checked_in	query		bool	false	"Only applicants who have (or have not) checked in"
//	@Param			priority	query		bool	false	"Only applicants who submitted by the priority deadline"
//	@Param			interest	query		bool	false	"Only applicants who gave the interest answer and submitted by the priority deadline"
//	@Param			status		query		string	false	"Only applicants with this review status, released or not"	Enums(submitted, accepted, waitlisted, rejected)
//	@Param			filters		query		string	false	"JSON array of {field, op, values, min, max}"
//	@Param			starred		query		bool	false	"Only applicants the sponsor's team starred"
//	@Param			booth		query		bool	false	"Only applicants who shared their profile at the sponsor's booth"
//	@Param			viewed		query		bool	false	"Only applicants the sponsor's team has (or has not) marked viewed"
//	@Param			ids			query		string	false	"Comma-separated application IDs to narrow to (at most 200)"
//	@Param			part		query		int		false	"Which 200-resume part to download, starting at 1 (default)"
//	@Success		200			{file}		file
//	@Failure		400			{object}	object{error=string}
//	@Failure		401			{object}	object{error=string}
//	@Failure		403			{object}	object{error=string}
//	@Failure		404			{object}	object{error=string}
//	@Failure		500			{object}	object{error=string}
//	@Failure		502			{object}	object{error=string}
//	@Failure		503			{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/sponsor/applicants/resumes.zip [get]
func (app *application) downloadSponsorResumesZipHandler(w http.ResponseWriter, r *http.Request) {
	if app.gcsClient == nil {
		writeJSONError(w, http.StatusServiceUnavailable, "resume downloads are not configured")
		return
	}
	view, err := app.loadSponsorView(r)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	q, err := view.parseSponsorQuery(r)
	if err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	part := 1
	if value := r.URL.Query().Get("part"); value != "" {
		part, err = strconv.Atoi(value)
		if err != nil || part < 1 {
			app.badRequestResponse(w, r, errors.New("part must be a whole number from 1"))
			return
		}
	}
	offset := (part - 1) * sponsorZipPartSize
	withResume, err := app.store.Application.ListResumesForSponsor(r.Context(), q, offset, sponsorZipPartSize)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if len(withResume) == 0 {
		app.notFoundResponse(w, r, fmt.Errorf("no resumes in part %d", part))
		return
	}
	app.logSponsorExport(r, "resume_zip", len(withResume))

	logger := app.requestLogger(r)
	if err := http.NewResponseController(w).SetWriteDeadline(time.Now().Add(sponsorZipWriteTimeout)); err != nil {
		logger.Warnw("could not extend write deadline for resume zip", "error", err)
	}

	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	prefetch := app.prefetchResumes(ctx, withResume)
	next := 0
	// Close whatever was opened ahead but never written (a client gone
	// mid-download). Cancelling makes the remaining opens fail fast.
	defer func() {
		cancel()
		prefetch.drain(next)
	}()

	// Nothing is sent until the first entry, so a part where no resume could
	// be fetched is still reported as an error instead of an empty zip.
	var zw *zip.Writer
	var missing []string
	for i, a := range withResume {
		res := prefetch.take(i)
		next = i + 1
		if res.err == nil {
			if zw == nil {
				w.Header().Set("Content-Type", "application/zip")
				// The range in the name keeps the parts apart in a downloads folder.
				w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="resumes_%d-%d.zip"`, offset+1, offset+len(withResume)))
				zw = zip.NewWriter(w)
			}
			res.err = writeResumeToZip(zw, resumeFileName(a), res.obj)
			res.obj.Close()
		}
		if res.err != nil {
			if ctx.Err() != nil {
				return
			}
			logger.Warnw("skipped resume in sponsor zip", "application_id", a.ID, "error", res.err)
			missing = append(missing, resumeFileName(a))
		}
	}

	if zw == nil {
		writeJSONError(w, http.StatusBadGateway, "none of the resumes in this part could be fetched from storage")
		return
	}
	if len(missing) > 0 {
		if err := writeMissingList(zw, missing); err != nil {
			logger.Warnw("could not add missing list to sponsor resume zip", "error", err)
		}
	}
	if err := zw.Close(); err != nil {
		logger.Warnw("failed to finish sponsor resume zip", "error", err)
	}
}

// writeResumeToZip copies one opened resume into the zip.
func writeResumeToZip(zw *zip.Writer, name string, obj io.Reader) error {
	// PDFs barely compress, so store them as-is and save the CPU.
	entry, err := zw.CreateHeader(&zip.FileHeader{
		Name:     name,
		Method:   zip.Store,
		Modified: time.Now(),
	})
	if err != nil {
		return err
	}
	_, err = io.Copy(entry, obj)
	return err
}

// writeMissingList names the resumes that could not be fetched, so a sponsor
// knows the zip is short rather than finding out later.
func writeMissingList(zw *zip.Writer, missing []string) error {
	entry, err := zw.Create("missing.txt")
	if err != nil {
		return err
	}
	_, err = io.WriteString(entry, "These resumes could not be fetched and are not in this zip:\n\n"+strings.Join(missing, "\n")+"\n")
	return err
}

type openedResume struct {
	obj io.ReadCloser
	err error
}

// resumePrefetch opens resumes in order, at most sponsorZipPrefetch ahead of
// the writer. Every channel in opened receives exactly one result, so the
// writer can always drain the rest.
type resumePrefetch struct {
	opened []chan openedResume
	slots  chan struct{}
}

func (app *application) prefetchResumes(ctx context.Context, applicants []store.SponsorApplicant) *resumePrefetch {
	p := &resumePrefetch{
		opened: make([]chan openedResume, len(applicants)),
		slots:  make(chan struct{}, sponsorZipPrefetch),
	}
	for i := range p.opened {
		p.opened[i] = make(chan openedResume, 1)
	}
	go func() {
		for i, a := range applicants {
			select {
			case p.slots <- struct{}{}:
			case <-ctx.Done():
				for _, ch := range p.opened[i:] {
					ch <- openedResume{err: ctx.Err()}
				}
				return
			}
			go func() {
				obj, err := app.gcsClient.OpenObject(ctx, *a.ResumePath)
				p.opened[i] <- openedResume{obj: obj, err: err}
			}()
		}
	}()
	return p
}

// take waits for resume i and frees its slot for the next open.
func (p *resumePrefetch) take(i int) openedResume {
	res := <-p.opened[i]
	// Non-blocking: after a cancel, results arrive without a slot taken.
	select {
	case <-p.slots:
	default:
	}
	return res
}

// drain closes every resume from i on that was opened but not written.
func (p *resumePrefetch) drain(i int) {
	for _, ch := range p.opened[i:] {
		if res := <-ch; res.obj != nil {
			res.obj.Close()
		}
	}
}
