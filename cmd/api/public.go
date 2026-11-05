package main

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/hackutd/harp/internal/store"
)

// Cache lifetime for logo bytes fetched at a versioned URL. The version is the
// row's updated_at, so a new upload produces a new URL and the old one can be
// cached forever.
const publicLogoImmutableMaxAge = 365 * 24 * time.Hour

// Cache lifetime for logo bytes fetched without (or with a stale) version.
const publicLogoDefaultMaxAge = 5 * time.Minute

// PublicSponsor is the sponsor shape exposed on the public API. Logos are
// referenced by URL rather than inlined as base64 so consumers can cache them
// as images.
type PublicSponsor struct {
	ID           string    `json:"id"`
	Name         string    `json:"name"`
	Tier         string    `json:"tier"`
	LogoURL      string    `json:"logo_url"`
	WebsiteURL   string    `json:"website_url"`
	Description  string    `json:"description"`
	DisplayOrder int       `json:"display_order"`
	CreatedAt    time.Time `json:"created_at"`
	UpdatedAt    time.Time `json:"updated_at"`
}

type PublicSponsorListResponse struct {
	Sponsors []PublicSponsor `json:"sponsors"`
}

// PublicTrack is a sponsor's challenge as the public API shows it. Its shape
// predates challenges living on sponsors, and the marketing site still reads it:
// ID is the sponsor's, and LogoURL is the sponsor's logo.
type PublicTrack struct {
	ID           string            `json:"id"`
	Title        string            `json:"title"`
	SponsorName  string            `json:"sponsor_name"`
	Description  string            `json:"description"`
	Prizes       store.TrackPrizes `json:"prizes"`
	ResourcesURL string            `json:"resources_url"`
	// Organizer marks the hackathon's own prizes (hidden sponsor rows).
	Organizer    bool      `json:"organizer"`
	LogoURL      string    `json:"logo_url"`
	DisplayOrder int       `json:"display_order"`
	CreatedAt    time.Time `json:"created_at"`
	UpdatedAt    time.Time `json:"updated_at"`
}

type PublicTrackListResponse struct {
	Tracks []PublicTrack `json:"tracks"`
}

func logoVersion(updatedAt time.Time) string {
	return strconv.FormatInt(updatedAt.Unix(), 10)
}

// publicLogoURL builds the absolute, versioned URL for a resource's logo, or ""
// when the row has no logo.
func (app *application) publicLogoURL(resource, id string, hasLogo bool, updatedAt time.Time) string {
	if !hasLogo {
		return ""
	}
	return fmt.Sprintf("%s/v1/public/%s/%s/logo?v=%s",
		strings.TrimRight(app.config.appURL, "/"), resource, id, logoVersion(updatedAt))
}

func (app *application) toPublicSponsor(s store.Sponsor) PublicSponsor {
	return PublicSponsor{
		ID:           s.ID,
		Name:         s.Name,
		Tier:         s.Tier,
		LogoURL:      app.publicLogoURL("sponsors", s.ID, s.HasLogo, s.UpdatedAt),
		WebsiteURL:   s.WebsiteURL,
		Description:  s.Description,
		DisplayOrder: s.DisplayOrder,
		CreatedAt:    s.CreatedAt,
		UpdatedAt:    s.UpdatedAt,
	}
}

// toPublicTrack maps a sponsor's challenge to a track. order is its position in
// wall order, since the marketing site sorts tracks by display_order alone.
func (app *application) toPublicTrack(s store.Sponsor, order int) PublicTrack {
	prizes := s.ChallengePrizes
	if prizes == nil {
		prizes = store.TrackPrizes{}
	}
	return PublicTrack{
		ID:           s.ID,
		Title:        s.ChallengeTitle,
		SponsorName:  s.Name,
		Description:  s.ChallengeStatement,
		Prizes:       prizes,
		ResourcesURL: s.ChallengeResourcesURL,
		Organizer:    s.Hidden,
		LogoURL:      app.publicLogoURL("sponsors", s.ID, s.HasLogo, s.UpdatedAt),
		DisplayOrder: order,
		CreatedAt:    s.CreatedAt,
		UpdatedAt:    s.UpdatedAt,
	}
}

// serveLogo writes a stored base64 logo as raw image bytes with cache headers.
// The response is immutable only when the request carries the current version,
// so a stale or missing ?v never pins an old logo in a shared cache.
func (app *application) serveLogo(w http.ResponseWriter, r *http.Request, logoData, contentType string, updatedAt time.Time) {
	if logoData == "" || contentType == "" {
		app.notFoundResponse(w, r, errors.New("logo not found"))
		return
	}

	decoded, err := base64.StdEncoding.DecodeString(logoData)
	if err != nil {
		app.internalServerError(w, r, fmt.Errorf("stored logo is not valid base64: %w", err))
		return
	}

	version := logoVersion(updatedAt)
	etag := `"` + version + `"`

	cacheControl := fmt.Sprintf("public, max-age=%d", int(publicLogoDefaultMaxAge.Seconds()))
	if r.URL.Query().Get("v") == version {
		cacheControl = fmt.Sprintf("public, max-age=%d, immutable", int(publicLogoImmutableMaxAge.Seconds()))
	}

	w.Header().Set("Cache-Control", cacheControl)
	w.Header().Set("ETag", etag)

	if r.Header.Get("If-None-Match") == etag {
		w.WriteHeader(http.StatusNotModified)
		return
	}

	w.Header().Set("Content-Type", contentType)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Length", strconv.Itoa(len(decoded)))
	w.WriteHeader(http.StatusOK)
	if _, err := w.Write(decoded); err != nil {
		app.requestLogger(r).Warnw("failed to write logo response", "error", err)
	}
}

// getPublicScheduleHandler returns the full schedule (public, API key auth)
//
//	@Summary		Get schedule (Public)
//	@Description	Returns the full event schedule, ordered by start time ascending
//	@Tags			public
//	@Produce		json
//	@Param			X-API-Key	header		string	true	"API Key"
//	@Success		200			{object}	ScheduleListResponse
//	@Failure		401			{object}	object{error=string}
//	@Failure		500			{object}	object{error=string}
//	@Router			/public/schedule [get]
func (app *application) getPublicScheduleHandler(w http.ResponseWriter, r *http.Request) {
	app.listScheduleHandler(w, r)
}

// getPublicSponsorsHandler returns all sponsors (public, API key auth)
//
//	@Summary		Get sponsors (Public)
//	@Description	Returns all sponsors except hidden ones, grouped by tier in the admin-set tier order (tiers not in it last), then by display order within a tier. Each sponsor's logo is referenced by logo_url (an absolute, versioned URL to /public/sponsors/{sponsorID}/logo), or "" when the sponsor has no logo. Logo bytes are not inlined.
//	@Tags			public
//	@Produce		json
//	@Param			X-API-Key	header		string	true	"API Key"
//	@Success		200			{object}	PublicSponsorListResponse
//	@Failure		401			{object}	object{error=string}
//	@Failure		500			{object}	object{error=string}
//	@Router			/public/sponsors [get]
func (app *application) getPublicSponsorsHandler(w http.ResponseWriter, r *http.Request) {
	sponsors, err := app.sponsorsInWallOrder(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	out := make([]PublicSponsor, 0, len(sponsors))
	for _, s := range sponsors {
		if !s.Hidden {
			out = append(out, app.toPublicSponsor(s))
		}
	}

	if err := app.jsonResponse(w, http.StatusOK, PublicSponsorListResponse{Sponsors: out}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// sponsorsInWallOrder lists every sponsor, hidden ones included, in the order
// the public sponsor wall shows them.
func (app *application) sponsorsInWallOrder(ctx context.Context) ([]store.Sponsor, error) {
	sponsors, err := app.store.Sponsors.List(ctx)
	if err != nil {
		return nil, err
	}
	tierOrder, err := app.store.Settings.GetSponsorTierOrder(ctx)
	if err != nil {
		return nil, err
	}
	sortSponsorsByTier(sponsors, tierOrder)
	return sponsors, nil
}

// sortSponsorsByTier orders sponsors by their tier's position in tierOrder,
// with unlisted tiers last. The sort is stable, so the display order List
// returns holds within each tier, and the site's sections follow tierOrder.
func sortSponsorsByTier(sponsors []store.Sponsor, tierOrder []string) {
	rank := make(map[string]int, len(tierOrder))
	for i, tier := range tierOrder {
		rank[tier] = i
	}
	rankOf := func(tier string) int {
		if i, ok := rank[strings.TrimSpace(tier)]; ok {
			return i
		}
		return len(tierOrder)
	}
	sort.SliceStable(sponsors, func(i, j int) bool {
		return rankOf(sponsors[i].Tier) < rankOf(sponsors[j].Tier)
	})
}

// getPublicSponsorLogoHandler serves a sponsor's logo as an image (public, no auth)
//
//	@Summary		Get sponsor logo (Public)
//	@Description	Returns the sponsor's logo as raw image bytes with the stored content type. No API key is required so the URL can be used directly in an <img> tag or by an image optimizer. Responses carry an ETag; when ?v matches the current version the response is immutable for a year, otherwise it is cacheable for five minutes.
//	@Tags			public
//	@Produce		image/png
//	@Produce		image/jpeg
//	@Produce		image/webp
//	@Produce		image/gif
//	@Param			sponsorID	path	string	true	"Sponsor ID"
//	@Param			v			query	string	false	"Logo version (updated_at as unix seconds), as embedded in logo_url"
//	@Success		200			{file}	binary
//	@Success		304
//	@Failure		404	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Router			/public/sponsors/{sponsorID}/logo [get]
func (app *application) getPublicSponsorLogoHandler(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "sponsorID")
	if id == "" {
		app.badRequestResponse(w, r, errors.New("missing sponsor ID"))
		return
	}

	sponsor, err := app.store.Sponsors.GetByID(r.Context(), id)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			app.notFoundResponse(w, r, errors.New("sponsor not found"))
			return
		}
		app.internalServerError(w, r, err)
		return
	}

	app.serveLogo(w, r, sponsor.LogoData, sponsor.LogoContentType, sponsor.UpdatedAt)
}

// getPublicFAQHandler returns all FAQs (public, API key auth)
//
//	@Summary		Get FAQs (Public)
//	@Description	Returns all frequently asked questions, ordered by display order
//	@Tags			public
//	@Produce		json
//	@Param			X-API-Key	header		string	true	"API Key"
//	@Success		200			{object}	FAQListResponse
//	@Failure		401			{object}	object{error=string}
//	@Failure		500			{object}	object{error=string}
//	@Router			/public/faq [get]
func (app *application) getPublicFAQHandler(w http.ResponseWriter, r *http.Request) {
	app.listFAQsHandler(w, r)
}

// getPublicTracksHandler returns every sponsor's challenge (public, API key auth)
//
//	@Summary		Get tracks (Public)
//	@Description	Returns one track per sponsor with a challenge, hidden sponsors included (organizer=true: the hackathon's own prizes), in sponsor wall order; display_order is the track's position in that order. id is the sponsor's ID, sponsor_name its name, and logo_url its logo (an absolute, versioned URL to /public/sponsors/{sponsorID}/logo), or "" when the sponsor has no logo. Logo bytes are not inlined.
//	@Tags			public
//	@Produce		json
//	@Param			X-API-Key	header		string	true	"API Key"
//	@Success		200			{object}	PublicTrackListResponse
//	@Failure		401			{object}	object{error=string}
//	@Failure		500			{object}	object{error=string}
//	@Router			/public/tracks [get]
func (app *application) getPublicTracksHandler(w http.ResponseWriter, r *http.Request) {
	sponsors, err := app.sponsorsInWallOrder(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}

	out := make([]PublicTrack, 0, len(sponsors))
	for _, s := range sponsors {
		if s.ChallengeTitle != "" {
			out = append(out, app.toPublicTrack(s, len(out)))
		}
	}

	if err := app.jsonResponse(w, http.StatusOK, PublicTrackListResponse{Tracks: out}); err != nil {
		app.internalServerError(w, r, err)
	}
}
