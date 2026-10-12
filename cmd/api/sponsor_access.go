package main

import (
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/hackutd/harp/internal/store"
)

// publicMailDomains can never be granted as a whole domain: anyone can make an
// address there, so the grant would open the portal to the public.
var publicMailDomains = map[string]bool{
	"gmail.com": true, "googlemail.com": true, "outlook.com": true, "hotmail.com": true,
	"live.com": true, "msn.com": true, "yahoo.com": true, "icloud.com": true, "me.com": true,
	"aol.com": true, "proton.me": true, "protonmail.com": true,
}

type SponsorAccessPayload struct {
	SponsorID string    `json:"sponsor_id" validate:"required,uuid"`
	Email     string    `json:"email" validate:"omitempty,email,max=254"`
	Domain    string    `json:"domain" validate:"omitempty,fqdn,max=253"`
	ExpiresAt time.Time `json:"expires_at" validate:"required"`
	// OnsiteInterviews is the special offer for a sponsor below Title and
	// Platinum, which have on-site interviews regardless.
	OnsiteInterviews bool `json:"onsite_interviews"`
}

type SponsorAccessListResponse struct {
	Access []store.SponsorAccess `json:"access"`
}

// existingUsersLimit caps how many matching accounts a grant lists; the
// total count still says how many there are.
const existingUsersLimit = 20

// SponsorAccessResponse is a saved entry plus the accounts that already
// exist for its email or domain. Those keep their role: a hacker among them
// is offered the sponsor portal at sign-in, or can be switched from Users.
type SponsorAccessResponse struct {
	store.SponsorAccess
	ExistingUsers     []store.UserListItem `json:"existing_users"`
	ExistingUserCount int                  `json:"existing_user_count"`
}

// existingUsersFor lists the accounts an access entry would admit.
func (app *application) existingUsersFor(r *http.Request, access *store.SponsorAccess) (*store.UserSearchResult, error) {
	var email, domain string
	if access.Email != nil {
		email = *access.Email
	}
	if access.Domain != nil {
		domain = *access.Domain
	}
	return app.store.Users.ListByEmailOrDomain(r.Context(), email, domain, existingUsersLimit)
}

// toSponsorAccess validates the payload and builds the entry it describes.
func (p SponsorAccessPayload) toSponsorAccess() (*store.SponsorAccess, error) {
	p.Email = strings.ToLower(strings.TrimSpace(p.Email))
	p.Domain = strings.ToLower(strings.TrimPrefix(strings.TrimSpace(p.Domain), "@"))
	if err := Validate.Struct(p); err != nil {
		return nil, err
	}
	if (p.Email == "") == (p.Domain == "") {
		return nil, errors.New("set exactly one of email or domain")
	}
	if publicMailDomains[p.Domain] {
		return nil, fmt.Errorf("%s is a public email provider; add individual emails instead", p.Domain)
	}
	if !p.ExpiresAt.After(time.Now()) {
		return nil, errors.New("expires_at must be in the future")
	}

	access := &store.SponsorAccess{SponsorID: p.SponsorID, ExpiresAt: p.ExpiresAt, OnsiteInterviews: p.OnsiteInterviews}
	if p.Email != "" {
		access.Email = &p.Email
	} else {
		access.Domain = &p.Domain
	}
	return access, nil
}

// listSponsorAccessHandler lists who may sign in as a sponsor.
//
//	@Summary		List sponsor access (Super Admin)
//	@Description	Lists the emails and domains allowed to sign in to the sponsor portal
//	@Tags			superadmin/sponsor-access
//	@Produce		json
//	@Success		200	{object}	SponsorAccessListResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/sponsor-access [get]
func (app *application) listSponsorAccessHandler(w http.ResponseWriter, r *http.Request) {
	entries, err := app.store.SponsorAccess.List(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusOK, SponsorAccessListResponse{Access: entries}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// createSponsorAccessHandler allows an email or domain to sign in as a sponsor.
//
//	@Summary		Create sponsor access (Super Admin)
//	@Description	Allows one email, or every email on a domain, to sign in to the sponsor portal until expires_at. Set exactly one of email and domain. The response lists accounts that already exist for it; they keep their role, and a hacker among them is offered the switch at sign-in.
//	@Tags			superadmin/sponsor-access
//	@Accept			json
//	@Produce		json
//	@Param			access	body		SponsorAccessPayload	true	"Access to grant"
//	@Success		201		{object}	SponsorAccessResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		404		{object}	object{error=string}
//	@Failure		409		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/sponsor-access [post]
func (app *application) createSponsorAccessHandler(w http.ResponseWriter, r *http.Request) {
	var payload SponsorAccessPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	access, err := payload.toSponsorAccess()
	if err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	// Looked up before the write so a lookup failure never leaves a grant
	// behind that the UI reported as failed.
	existing, err := app.existingUsersFor(r, access)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if err := app.store.SponsorAccess.Create(r.Context(), access); err != nil {
		app.sponsorAccessStoreError(w, r, err)
		return
	}
	resp := SponsorAccessResponse{SponsorAccess: *access, ExistingUsers: existing.Users, ExistingUserCount: existing.TotalCount}
	if err := app.jsonResponse(w, http.StatusCreated, resp); err != nil {
		app.internalServerError(w, r, err)
	}
}

// updateSponsorAccessHandler replaces one sponsor access entry.
//
//	@Summary		Update sponsor access (Super Admin)
//	@Description	Replaces the sponsor, email or domain, and expiry of one sponsor access entry. The response lists accounts that already exist for the new email or domain.
//	@Tags			superadmin/sponsor-access
//	@Accept			json
//	@Produce		json
//	@Param			accessID	path		string					true	"Sponsor access ID"
//	@Param			access		body		SponsorAccessPayload	true	"Updated access"
//	@Success		200			{object}	SponsorAccessResponse
//	@Failure		400			{object}	object{error=string}
//	@Failure		401			{object}	object{error=string}
//	@Failure		403			{object}	object{error=string}
//	@Failure		404			{object}	object{error=string}
//	@Failure		409			{object}	object{error=string}
//	@Failure		500			{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/sponsor-access/{accessID} [put]
func (app *application) updateSponsorAccessHandler(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "accessID")
	if err := Validate.Var(id, "required,uuid"); err != nil {
		app.badRequestResponse(w, r, errors.New("invalid sponsor access ID"))
		return
	}
	var payload SponsorAccessPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	access, err := payload.toSponsorAccess()
	if err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	access.ID = id

	existing, err := app.existingUsersFor(r, access)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if err := app.store.SponsorAccess.Update(r.Context(), access); err != nil {
		app.sponsorAccessStoreError(w, r, err)
		return
	}
	resp := SponsorAccessResponse{SponsorAccess: *access, ExistingUsers: existing.Users, ExistingUserCount: existing.TotalCount}
	if err := app.jsonResponse(w, http.StatusOK, resp); err != nil {
		app.internalServerError(w, r, err)
	}
}

// deleteSponsorAccessHandler revokes one sponsor access entry immediately.
//
//	@Summary		Delete sponsor access (Super Admin)
//	@Description	Revokes one sponsor access entry. Sponsors it admitted lose portal access on their next request.
//	@Tags			superadmin/sponsor-access
//	@Param			accessID	path	string	true	"Sponsor access ID"
//	@Success		204
//	@Failure		400	{object}	object{error=string}
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		404	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/sponsor-access/{accessID} [delete]
func (app *application) deleteSponsorAccessHandler(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "accessID")
	if err := Validate.Var(id, "required,uuid"); err != nil {
		app.badRequestResponse(w, r, errors.New("invalid sponsor access ID"))
		return
	}
	if err := app.store.SponsorAccess.Delete(r.Context(), id); err != nil {
		app.sponsorAccessStoreError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (app *application) sponsorAccessStoreError(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, store.ErrNotFound):
		app.notFoundResponse(w, r, errors.New("sponsor or sponsor access not found"))
	case errors.Is(err, store.ErrConflict):
		app.conflictResponse(w, r, errors.New("that email or domain already has sponsor access"))
	default:
		app.internalServerError(w, r, err)
	}
}

type SponsorPortalSettingsPayload struct {
	ConsentField  string   `json:"consent_field" validate:"max=100"`
	VisibleFields []string `json:"visible_fields" validate:"required,max=100,dive,required,max=100"`
	// InterestField is a select question; InterestOption is the answer that
	// means interested. Both empty hide the sponsors' Interest filter.
	InterestField  string `json:"interest_field" validate:"max=100,required_with=InterestOption"`
	InterestOption string `json:"interest_option" validate:"max=500,required_with=InterestField"`
}

// getSponsorPortalSettingsHandler returns the sponsor portal settings.
//
//	@Summary		Get sponsor portal settings (Super Admin)
//	@Description	Returns the consent checkbox that admits an applicant to the sponsor portal, and the fields sponsors can see
//	@Tags			superadmin/settings
//	@Produce		json
//	@Success		200	{object}	store.SponsorPortalSettings
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/settings/sponsor-portal [get]
func (app *application) getSponsorPortalSettingsHandler(w http.ResponseWriter, r *http.Request) {
	settings, err := app.store.Settings.GetSponsorPortal(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusOK, settings); err != nil {
		app.internalServerError(w, r, err)
	}
}

// setSponsorPortalSettingsHandler updates the sponsor portal settings.
//
//	@Summary		Update sponsor portal settings (Super Admin)
//	@Description	Sets the consent checkbox that admits an applicant to the sponsor portal (empty hides everyone) and the fields sponsors can see, and the select answer behind the sponsors' Interest filter. Every field must exist in the application schema.
//	@Tags			superadmin/settings
//	@Accept			json
//	@Produce		json
//	@Param			settings	body		SponsorPortalSettingsPayload	true	"Sponsor portal settings"
//	@Success		200			{object}	store.SponsorPortalSettings
//	@Failure		400			{object}	object{error=string}
//	@Failure		401			{object}	object{error=string}
//	@Failure		403			{object}	object{error=string}
//	@Failure		500			{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/settings/sponsor-portal [put]
func (app *application) setSponsorPortalSettingsHandler(w http.ResponseWriter, r *http.Request) {
	var payload SponsorPortalSettingsPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	schema, err := app.store.Settings.GetApplicationSchema(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	types := make(map[string]string, len(schema))
	options := make(map[string][]string, len(schema))
	for _, f := range schema {
		types[f.ID] = f.Type
		options[f.ID] = f.Options
	}
	if payload.ConsentField != "" && types[payload.ConsentField] != "checkbox" {
		app.badRequestResponse(w, r, fmt.Errorf("consent field %q must be a checkbox in the application form", payload.ConsentField))
		return
	}
	for _, id := range payload.VisibleFields {
		if _, ok := types[id]; !ok {
			app.badRequestResponse(w, r, fmt.Errorf("field %q is not in the application form", id))
			return
		}
	}
	if payload.InterestField != "" {
		if types[payload.InterestField] != "select" {
			app.badRequestResponse(w, r, fmt.Errorf("interest field %q must be a select in the application form", payload.InterestField))
			return
		}
		if !slices.Contains(options[payload.InterestField], payload.InterestOption) {
			app.badRequestResponse(w, r, fmt.Errorf("interest option %q is not an option of %q", payload.InterestOption, payload.InterestField))
			return
		}
	}

	settings := store.SponsorPortalSettings{
		ConsentField:   payload.ConsentField,
		VisibleFields:  payload.VisibleFields,
		InterestField:  payload.InterestField,
		InterestOption: payload.InterestOption,
	}
	if err := app.store.Settings.SetSponsorPortal(r.Context(), settings); err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusOK, settings); err != nil {
		app.internalServerError(w, r, err)
	}
}
