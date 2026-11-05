package main

import (
	"encoding/base64"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/hackutd/harp/internal/store"
)

var allowedLogoContentTypes = map[string]bool{
	"image/png":  true,
	"image/jpeg": true,
	"image/webp": true,
	"image/gif":  true,
}

const maxLogoBytes = 1 * 1024 * 1024 // 1MB decoded limit

// Prize limits match the marketing site's validator for /v1/public/tracks.
type TrackPrizePayload struct {
	Place string `json:"place" validate:"required,min=1,max=50"`
	Prize string `json:"prize" validate:"required,min=1,max=200"`
}

type SponsorPayload struct {
	Name                  string              `json:"name" validate:"required,min=1,max=100"`
	Tier                  string              `json:"tier" validate:"required,min=1,max=50"`
	WebsiteURL            string              `json:"website_url" validate:"omitempty,http_url"`
	Description           string              `json:"description"`
	DisplayOrder          int                 `json:"display_order" validate:"min=0"`
	Hidden                bool                `json:"hidden"`
	ChallengeTitle        string              `json:"challenge_title" validate:"max=200"`
	ChallengeStatement    string              `json:"challenge_statement"`
	ChallengeResourcesURL string              `json:"challenge_resources_url" validate:"omitempty,http_url"`
	ChallengePrizes       []TrackPrizePayload `json:"challenge_prizes" validate:"max=10,dive"`
}

// toSponsor builds the store row. A challenge is keyed on its title, so the
// other challenge fields are refused without one rather than silently hidden.
func (p SponsorPayload) toSponsor(id string) (*store.Sponsor, error) {
	title := strings.TrimSpace(p.ChallengeTitle)
	if title == "" && (p.ChallengeStatement != "" || p.ChallengeResourcesURL != "" || len(p.ChallengePrizes) > 0) {
		return nil, errors.New("challenge needs a title")
	}

	// Never nil: the challenge_prizes column is NOT NULL.
	prizes := make(store.TrackPrizes, 0, len(p.ChallengePrizes))
	for _, prize := range p.ChallengePrizes {
		prizes = append(prizes, store.TrackPrize{Place: prize.Place, Prize: prize.Prize})
	}

	return &store.Sponsor{
		ID:                    id,
		Name:                  p.Name,
		Tier:                  p.Tier,
		WebsiteURL:            p.WebsiteURL,
		Description:           p.Description,
		DisplayOrder:          p.DisplayOrder,
		Hidden:                p.Hidden,
		ChallengeTitle:        title,
		ChallengeStatement:    p.ChallengeStatement,
		ChallengeResourcesURL: p.ChallengeResourcesURL,
		ChallengePrizes:       prizes,
	}, nil
}

type SponsorListResponse struct {
	Sponsors []SponsorResponse `json:"sponsors"`
}

// SponsorResponse links the logo instead of carrying it, so the admin list
// stays small however many sponsors upload one.
type SponsorResponse struct {
	store.Sponsor
	// LogoURL is the versioned /public/sponsors/{sponsorID}/logo URL, or "".
	LogoURL string `json:"logo_url"`
}

func (app *application) newSponsorResponse(s store.Sponsor) SponsorResponse {
	return SponsorResponse{Sponsor: s, LogoURL: app.publicLogoURL("sponsors", s.ID, s.HasLogo, s.UpdatedAt)}
}

type LogoUploadPayload struct {
	LogoData    string `json:"logo_data" validate:"required"`
	ContentType string `json:"content_type" validate:"required"`
}

// SponsorTierOrder is the order of tier sections on the public site.
type SponsorTierOrder struct {
	Tiers []string `json:"tiers" validate:"max=100,dive,required,max=50"`
}

type RenameSponsorTierPayload struct {
	From string `json:"from" validate:"required,max=50"`
	To   string `json:"to" validate:"required,max=50"`
}

type SponsorEditPermissionResponse struct {
	Enabled bool `json:"enabled"`
}

// getSponsorEditPermissionHandler returns whether the current user may edit sponsors (Admin)
//
//	@Summary		Get sponsor edit permission (Admin)
//	@Description	Returns whether the current user may create, update, or delete sponsors. Super admins are always allowed; admins depend on the admin sponsor edit setting.
//	@Tags			admin/sponsors
//	@Produce		json
//	@Success		200	{object}	SponsorEditPermissionResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/sponsors/edit-permission [get]
func (app *application) getSponsorEditPermissionHandler(w http.ResponseWriter, r *http.Request) {
	user := getUserFromContext(r.Context())
	if user == nil {
		app.unauthorizedErrorResponse(w, r, errors.New("user not in context"))
		return
	}

	enabled := true
	if user.Role != store.RoleSuperAdmin {
		var err error
		enabled, err = app.store.Settings.GetAdminSponsorEditEnabled(r.Context())
		if err != nil {
			app.internalServerError(w, r, err)
			return
		}
	}

	if err := app.jsonResponse(w, http.StatusOK, SponsorEditPermissionResponse{Enabled: enabled}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// getSponsorTierOrderHandler returns the order of sponsor tiers (Admin)
//
//	@Summary		Get sponsor tier order (Admin)
//	@Description	Returns the tier names in the order the public site shows their sections. Tiers in use but missing from it are shown last.
//	@Tags			admin/sponsors
//	@Produce		json
//	@Success		200	{object}	SponsorTierOrder
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/sponsors/tier-order [get]
func (app *application) getSponsorTierOrderHandler(w http.ResponseWriter, r *http.Request) {
	tiers, err := app.store.Settings.GetSponsorTierOrder(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, SponsorTierOrder{Tiers: tiers}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// updateSponsorTierOrderHandler replaces the order of sponsor tiers (Admin)
//
//	@Summary		Update sponsor tier order (Admin)
//	@Description	Replaces the tier order. Names are trimmed and must be unique.
//	@Tags			admin/sponsors
//	@Accept			json
//	@Produce		json
//	@Param			tiers	body		SponsorTierOrder	true	"Tiers in display order"
//	@Success		200		{object}	SponsorTierOrder
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/sponsors/tier-order [put]
func (app *application) updateSponsorTierOrderHandler(w http.ResponseWriter, r *http.Request) {
	var req SponsorTierOrder
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	seen := make(map[string]bool, len(req.Tiers))
	for i := range req.Tiers {
		req.Tiers[i] = strings.TrimSpace(req.Tiers[i])
		if seen[req.Tiers[i]] {
			app.badRequestResponse(w, r, errors.New("duplicate tier: "+req.Tiers[i]))
			return
		}
		seen[req.Tiers[i]] = true
	}
	if req.Tiers == nil {
		req.Tiers = []string{}
	}

	if err := Validate.Struct(req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	if err := app.store.Settings.SetSponsorTierOrder(r.Context(), req.Tiers); err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, req); err != nil {
		app.internalServerError(w, r, err)
	}
}

// renameSponsorTierHandler renames a sponsor tier (Admin)
//
//	@Summary		Rename sponsor tier (Admin)
//	@Description	Moves every sponsor in tier from to tier to, and renames it in place in the tier order. Refused when to is already a tier (ignoring case). On-site interviews follow the name: Title and Platinum have them.
//	@Tags			admin/sponsors
//	@Accept			json
//	@Produce		json
//	@Param			rename	body		RenameSponsorTierPayload	true	"Old and new tier name"
//	@Success		200		{object}	SponsorTierOrder
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		409		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/sponsors/tier-order/rename [post]
func (app *application) renameSponsorTierHandler(w http.ResponseWriter, r *http.Request) {
	var req RenameSponsorTierPayload
	if err := readJSON(w, r, &req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	req.From = strings.TrimSpace(req.From)
	req.To = strings.TrimSpace(req.To)
	if err := Validate.Struct(req); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if req.From == req.To {
		app.badRequestResponse(w, r, errors.New("the new name is the same as the old one"))
		return
	}

	order, err := app.store.Settings.GetSponsorTierOrder(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	for _, tier := range order {
		if tier != req.From && strings.EqualFold(tier, req.To) {
			app.conflictResponse(w, r, errors.New("a tier named "+tier+" already exists"))
			return
		}
	}

	if err := app.store.Sponsors.RenameTier(r.Context(), req.From, req.To); err != nil {
		if errors.Is(err, store.ErrConflict) {
			app.conflictResponse(w, r, errors.New("a tier named "+req.To+" already exists"))
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	// shortcut: sponsors and order are two writes; if this one fails the new
	// name just sorts last until the order is saved again.
	for i, tier := range order {
		if tier == req.From {
			order[i] = req.To
		}
	}
	if err := app.store.Settings.SetSponsorTierOrder(r.Context(), order); err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, SponsorTierOrder{Tiers: order}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// listSponsorsHandler returns all sponsors (Super Admin)
//
//	@Summary		List sponsors (Super Admin)
//	@Description	Returns all sponsors ordered by display order
//	@Tags			admin/sponsors
//	@Produce		json
//	@Success		200	{object}	SponsorListResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/sponsors [get]
func (app *application) listSponsorsHandler(w http.ResponseWriter, r *http.Request) {
	sponsors, err := app.store.Sponsors.List(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	out := make([]SponsorResponse, len(sponsors))
	for i, s := range sponsors {
		out[i] = app.newSponsorResponse(s)
	}
	if err := app.jsonResponse(w, http.StatusOK, SponsorListResponse{Sponsors: out}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// createSponsorHandler creates a new sponsor (Super Admin)
//
//	@Summary		Create sponsor (Super Admin)
//	@Description	Creates a new sponsor
//	@Tags			admin/sponsors
//	@Accept			json
//	@Produce		json
//	@Param			sponsor	body		SponsorPayload	true	"Sponsor to create"
//	@Success		201		{object}	SponsorResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/sponsors [post]
func (app *application) createSponsorHandler(w http.ResponseWriter, r *http.Request) {
	var payload SponsorPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	sponsor, err := payload.toSponsor("")
	if err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	if err := app.store.Sponsors.Create(r.Context(), sponsor); err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusCreated, app.newSponsorResponse(*sponsor)); err != nil {
		app.internalServerError(w, r, err)
	}
}

// updateSponsorHandler updates an existing sponsor (Super Admin)
//
//	@Summary		Update sponsor (Super Admin)
//	@Description	Updates an existing sponsor
//	@Tags			admin/sponsors
//	@Accept			json
//	@Produce		json
//	@Param			sponsorID	path		string			true	"Sponsor ID"
//	@Param			sponsor		body		SponsorPayload	true	"Sponsor updates"
//	@Success		200			{object}	SponsorResponse
//	@Failure		400			{object}	object{error=string}
//	@Failure		401			{object}	object{error=string}
//	@Failure		403			{object}	object{error=string}
//	@Failure		404			{object}	object{error=string}
//	@Failure		500			{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/sponsors/{sponsorID} [put]
func (app *application) updateSponsorHandler(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "sponsorID")
	if id == "" {
		app.badRequestResponse(w, r, errors.New("missing sponsor ID"))
		return
	}

	var payload SponsorPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	sponsor, err := payload.toSponsor(id)
	if err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	if err := app.store.Sponsors.Update(r.Context(), sponsor); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, errors.New("sponsor not found"))
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, app.newSponsorResponse(*sponsor)); err != nil {
		app.internalServerError(w, r, err)
	}
}

// deleteSponsorHandler deletes a sponsor (Super Admin)
//
//	@Summary		Delete sponsor (Super Admin)
//	@Description	Deletes a sponsor
//	@Tags			admin/sponsors
//	@Param			sponsorID	path	string	true	"Sponsor ID"
//	@Success		204
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		404	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/sponsors/{sponsorID} [delete]
func (app *application) deleteSponsorHandler(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "sponsorID")
	if id == "" {
		app.badRequestResponse(w, r, errors.New("missing sponsor ID"))
		return
	}

	if err := app.store.Sponsors.Delete(r.Context(), id); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, errors.New("sponsor not found"))
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	w.WriteHeader(http.StatusNoContent)
}

// uploadLogoHandler uploads a base64-encoded logo for a sponsor (Super Admin)
//
//	@Summary		Upload sponsor logo (Super Admin)
//	@Description	Uploads a base64-encoded logo image for a sponsor
//	@Tags			admin/sponsors
//	@Accept			json
//	@Produce		json
//	@Param			sponsorID	path		string				true	"Sponsor ID"
//	@Param			body		body		LogoUploadPayload	true	"Base64-encoded logo"
//	@Success		200			{object}	SponsorResponse
//	@Failure		400			{object}	object{error=string}
//	@Failure		401			{object}	object{error=string}
//	@Failure		403			{object}	object{error=string}
//	@Failure		404			{object}	object{error=string}
//	@Failure		500			{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/admin/sponsors/{sponsorID}/logo [put]
func (app *application) uploadLogoHandler(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "sponsorID")
	if id == "" {
		app.badRequestResponse(w, r, errors.New("missing sponsor ID"))
		return
	}

	if _, err := app.store.Sponsors.GetByID(r.Context(), id); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, errors.New("sponsor not found"))
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	var payload LogoUploadPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	if !allowedLogoContentTypes[payload.ContentType] {
		app.badRequestResponse(w, r, fmt.Errorf("unsupported content type: %s", payload.ContentType))
		return
	}

	decoded, err := base64.StdEncoding.DecodeString(payload.LogoData)
	if err != nil {
		app.badRequestResponse(w, r, errors.New("invalid base64 data"))
		return
	}

	if len(decoded) > maxLogoBytes {
		app.badRequestResponse(w, r, fmt.Errorf("logo exceeds maximum size of %d bytes", maxLogoBytes))
		return
	}

	if err := app.store.Sponsors.UpdateLogo(r.Context(), id, payload.LogoData, payload.ContentType); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, errors.New("sponsor not found"))
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	sponsor, err := app.store.Sponsors.GetByID(r.Context(), id)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	if err := app.jsonResponse(w, http.StatusOK, app.newSponsorResponse(*sponsor)); err != nil {
		app.internalServerError(w, r, err)
	}
}
