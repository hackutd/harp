package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/hackutd/harp/internal/store"
	"github.com/hackutd/harp/internal/store/storemock"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

// withSponsorRouteParam is a helper to add a URL parameter to a request for testing.
func withSponsorRouteParam(req *http.Request, sponsorID string) *http.Request {
	rctx := chi.NewRouteContext()
	rctx.URLParams.Add("sponsorID", sponsorID)
	return req.WithContext(context.WithValue(req.Context(), chi.RouteCtxKey, rctx))
}

func newTestSponsor(id string) store.Sponsor {
	return store.Sponsor{
		ID:              id,
		Name:            "Test Sponsor",
		Tier:            "Gold",
		LogoData:        "iVBORw0KGgo=",
		LogoContentType: "image/png",
		HasLogo:         true,
		WebsiteURL:      "https://example.com",
		Description:     "A test sponsor.",
		DisplayOrder:    1,
		CreatedAt:       time.Now(),
		UpdatedAt:       time.Now(),
	}
}

func TestListSponsors(t *testing.T) {
	app := newTestApplication(t)
	mockSponsors := app.store.Sponsors.(*storemock.MockSponsorsStore)

	t.Run("should list all sponsors", func(t *testing.T) {
		sponsors := []store.Sponsor{newTestSponsor("sponsor-1"), newTestSponsor("sponsor-2")}
		sponsors[1].LogoData = ""
		sponsors[1].LogoContentType = ""
		sponsors[1].HasLogo = false

		mockSponsors.On("List", mock.Anything).Return(sponsors, nil).Once()

		req, err := http.NewRequest(http.MethodGet, "/", nil)
		require.NoError(t, err)
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.listSponsorsHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		raw := rr.Body.String()
		assert.NotContains(t, raw, "logo_data", "the list links logos instead of carrying them")
		var body struct {
			Data SponsorListResponse `json:"data"`
		}
		err = json.NewDecoder(strings.NewReader(raw)).Decode(&body)
		require.NoError(t, err)
		assert.Len(t, body.Data.Sponsors, 2)
		assert.Contains(t, body.Data.Sponsors[0].LogoURL, "/v1/public/sponsors/sponsor-1/logo?v=")
		assert.Empty(t, body.Data.Sponsors[1].LogoURL)

		mockSponsors.AssertExpectations(t)
	})
}

func TestGetPublicSponsors(t *testing.T) {
	app := newTestApplication(t)
	mockSponsors := app.store.Sponsors.(*storemock.MockSponsorsStore)
	mux := app.mount()

	t.Run("should return sponsors with valid api key", func(t *testing.T) {
		sponsors := []store.Sponsor{newTestSponsor("sponsor-1")}
		mockSponsors.On("List", mock.Anything).Return(sponsors, nil).Once()
		app.store.Settings.(*storemock.MockSettingsStore).On("GetSponsorTierOrder", mock.Anything).Return(store.DefaultSponsorTierOrder, nil).Once()

		req, err := http.NewRequest(http.MethodGet, "/v1/public/sponsors", nil)
		require.NoError(t, err)
		req.Header.Set("X-API-Key", "test-api-key")

		rr := executeRequest(req, mux)
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct {
			Data SponsorListResponse `json:"data"`
		}
		err = json.NewDecoder(rr.Body).Decode(&body)
		require.NoError(t, err)
		assert.Len(t, body.Data.Sponsors, 1)

		mockSponsors.AssertExpectations(t)
	})

	t.Run("should group sponsors by tier order, unlisted tiers last", func(t *testing.T) {
		sponsor := func(id, tier string) store.Sponsor {
			sp := newTestSponsor(id)
			sp.Tier = tier
			return sp
		}
		// List returns display order; tiers interleave.
		sponsors := []store.Sponsor{
			sponsor("thanks-1", "Also Thanking"),
			sponsor("custom-1", "Food Partners"),
			sponsor("gold-1", "Gold"),
			sponsor("thanks-2", "Also Thanking"),
			sponsor("gold-2", "Gold"),
		}
		mockSponsors.On("List", mock.Anything).Return(sponsors, nil).Once()
		app.store.Settings.(*storemock.MockSettingsStore).On("GetSponsorTierOrder", mock.Anything).Return([]string{"Gold", "Also Thanking"}, nil).Once()

		req, err := http.NewRequest(http.MethodGet, "/v1/public/sponsors", nil)
		require.NoError(t, err)
		req.Header.Set("X-API-Key", "test-api-key")

		rr := executeRequest(req, mux)
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct {
			Data PublicSponsorListResponse `json:"data"`
		}
		require.NoError(t, json.NewDecoder(rr.Body).Decode(&body))
		var ids []string
		for _, sp := range body.Data.Sponsors {
			ids = append(ids, sp.ID)
		}
		assert.Equal(t, []string{"gold-1", "gold-2", "thanks-1", "thanks-2", "custom-1"}, ids)
	})

	t.Run("should leave hidden sponsors off the wall", func(t *testing.T) {
		hidden := newTestSponsor("hackutd")
		hidden.Hidden = true
		mockSponsors.On("List", mock.Anything).Return([]store.Sponsor{hidden, newTestSponsor("shown")}, nil).Once()
		app.store.Settings.(*storemock.MockSettingsStore).On("GetSponsorTierOrder", mock.Anything).Return(store.DefaultSponsorTierOrder, nil).Once()

		req, err := http.NewRequest(http.MethodGet, "/v1/public/sponsors", nil)
		require.NoError(t, err)
		req.Header.Set("X-API-Key", "test-api-key")

		rr := executeRequest(req, mux)
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct {
			Data PublicSponsorListResponse `json:"data"`
		}
		require.NoError(t, json.NewDecoder(rr.Body).Decode(&body))
		require.Len(t, body.Data.Sponsors, 1)
		assert.Equal(t, "shown", body.Data.Sponsors[0].ID)
	})

	t.Run("should return 401 with invalid api key", func(t *testing.T) {
		req, err := http.NewRequest(http.MethodGet, "/v1/public/sponsors", nil)
		require.NoError(t, err)
		req.Header.Set("X-API-Key", "wrong-key")

		rr := executeRequest(req, mux)
		checkResponseCode(t, http.StatusUnauthorized, rr.Code)
	})
}

func TestCreateSponsor(t *testing.T) {
	app := newTestApplication(t)
	mockSponsors := app.store.Sponsors.(*storemock.MockSponsorsStore)

	t.Run("should create a sponsor", func(t *testing.T) {
		mockSponsors.On("Create", mock.Anything, mock.AnythingOfType("*store.Sponsor")).Run(func(args mock.Arguments) {
			sponsor := args.Get(1).(*store.Sponsor)
			sponsor.ID = "new-sponsor"
		}).Return(nil).Once()

		body := `{"name":"New Sponsor","tier":"Platinum","website_url":"https://new.com","display_order":10}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createSponsorHandler))
		checkResponseCode(t, http.StatusCreated, rr.Code)

		var respBody struct {
			Data store.Sponsor `json:"data"`
		}
		err = json.NewDecoder(rr.Body).Decode(&respBody)
		require.NoError(t, err)
		assert.Equal(t, "new-sponsor", respBody.Data.ID)
		assert.Equal(t, "New Sponsor", respBody.Data.Name)

		mockSponsors.AssertExpectations(t)
	})

	t.Run("should return 400 for invalid payload", func(t *testing.T) {
		body := `{"name":""}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createSponsorHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	})

	t.Run("should save a hidden sponsor's challenge with a trimmed title", func(t *testing.T) {
		var saved *store.Sponsor
		mockSponsors.On("Create", mock.Anything, mock.AnythingOfType("*store.Sponsor")).Run(func(args mock.Arguments) {
			saved = args.Get(1).(*store.Sponsor)
		}).Return(nil).Once()

		body := `{"name":"HackUTD","tier":"HackUTD","hidden":true,"challenge_title":"  Best Overall ",
			"challenge_statement":"Build anything.","challenge_resources_url":"https://hackutd.co",
			"challenge_prizes":[{"place":"1st","prize":"$1000"}]}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createSponsorHandler))
		checkResponseCode(t, http.StatusCreated, rr.Code)
		require.NotNil(t, saved)
		assert.True(t, saved.Hidden)
		assert.Equal(t, "Best Overall", saved.ChallengeTitle)
		assert.Equal(t, "Build anything.", saved.ChallengeStatement)
		assert.Equal(t, "https://hackutd.co", saved.ChallengeResourcesURL)
		assert.Equal(t, store.TrackPrizes{{Place: "1st", Prize: "$1000"}}, saved.ChallengePrizes)
	})

	t.Run("should store no prizes as [] rather than NULL", func(t *testing.T) {
		var saved *store.Sponsor
		mockSponsors.On("Create", mock.Anything, mock.AnythingOfType("*store.Sponsor")).Run(func(args mock.Arguments) {
			saved = args.Get(1).(*store.Sponsor)
		}).Return(nil).Once()

		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(`{"name":"Plain","tier":"Gold"}`))
		require.NoError(t, err)
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createSponsorHandler))
		checkResponseCode(t, http.StatusCreated, rr.Code)
		require.NotNil(t, saved)
		assert.NotNil(t, saved.ChallengePrizes)
		assert.Empty(t, saved.ChallengePrizes)
	})

	for name, challenge := range map[string]string{
		"a statement without a title":     `"challenge_statement":"Build."`,
		"a blank title with prizes":       `"challenge_title":"  ","challenge_prizes":[{"place":"1st","prize":"x"}]`,
		"a non-http resources link":       `"challenge_title":"T","challenge_resources_url":"javascript:alert(1)"`,
		"a prize without a place":         `"challenge_title":"T","challenge_prizes":[{"place":"","prize":"x"}]`,
		"a title past the site's limit":   `"challenge_title":"` + strings.Repeat("x", 201) + `"`,
		"more prizes than the site shows": `"challenge_title":"T","challenge_prizes":[` + strings.TrimSuffix(strings.Repeat(`{"place":"1","prize":"x"},`, 11), ",") + `]`,
	} {
		t.Run("should return 400 for "+name, func(t *testing.T) {
			body := `{"name":"S","tier":"Gold",` + challenge + `}`
			req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
			require.NoError(t, err)
			req = setUserContext(req, newSuperAdminUser())

			rr := executeRequest(req, http.HandlerFunc(app.createSponsorHandler))
			checkResponseCode(t, http.StatusBadRequest, rr.Code)
		})
	}

	for _, websiteURL := range []string{
		"javascript:alert(document.cookie)",
		"JavaScript:alert(1)",
		"data:text/html,<script>alert(1)</script>",
		"vbscript:msgbox(1)",
		"ftp://example.com",
		"/relative/path",
	} {
		t.Run("should return 400 for website_url "+websiteURL, func(t *testing.T) {
			body, err := json.Marshal(map[string]any{"name": "Evil", "tier": "Gold", "website_url": websiteURL})
			require.NoError(t, err)
			req, err := http.NewRequest(http.MethodPost, "/", bytes.NewReader(body))
			require.NoError(t, err)
			req.Header.Set("Content-Type", "application/json")
			req = setUserContext(req, newSuperAdminUser())

			rr := executeRequest(req, http.HandlerFunc(app.createSponsorHandler))
			checkResponseCode(t, http.StatusBadRequest, rr.Code)
		})
	}
}

func TestUpdateSponsor(t *testing.T) {
	app := newTestApplication(t)
	mockSponsors := app.store.Sponsors.(*storemock.MockSponsorsStore)

	t.Run("should update a sponsor", func(t *testing.T) {
		sponsorID := "sponsor-to-update"

		mockSponsors.On("Update", mock.Anything, mock.AnythingOfType("*store.Sponsor")).Run(func(args mock.Arguments) {
			sponsor := args.Get(1).(*store.Sponsor)
			sponsor.CreatedAt = time.Now()
			sponsor.UpdatedAt = time.Now()
		}).Return(nil).Once()

		body := `{"name":"Updated Name","tier":"Gold","website_url":"https://example.com","display_order":1}`
		req, err := http.NewRequest(http.MethodPut, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())
		req = withSponsorRouteParam(req, sponsorID)

		rr := executeRequest(req, http.HandlerFunc(app.updateSponsorHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var respBody struct {
			Data store.Sponsor `json:"data"`
		}
		err = json.NewDecoder(rr.Body).Decode(&respBody)
		require.NoError(t, err)
		assert.Equal(t, "Updated Name", respBody.Data.Name)

		mockSponsors.AssertExpectations(t)
	})

	t.Run("should return 404 if sponsor not found", func(t *testing.T) {
		mockSponsors.On("Update", mock.Anything, mock.AnythingOfType("*store.Sponsor")).Return(store.ErrNotFound).Once()

		body := `{"name":"Updated Name","tier":"Gold","display_order":1}`
		req, err := http.NewRequest(http.MethodPut, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())
		req = withSponsorRouteParam(req, "nonexistent")

		rr := executeRequest(req, http.HandlerFunc(app.updateSponsorHandler))
		checkResponseCode(t, http.StatusNotFound, rr.Code)

		mockSponsors.AssertExpectations(t)
	})
}

func TestDeleteSponsor(t *testing.T) {
	app := newTestApplication(t)
	mockSponsors := app.store.Sponsors.(*storemock.MockSponsorsStore)

	t.Run("should delete a sponsor", func(t *testing.T) {
		mockSponsors.On("Delete", mock.Anything, "sponsor-to-delete").Return(nil).Once()

		req, err := http.NewRequest(http.MethodDelete, "/", nil)
		require.NoError(t, err)
		req = setUserContext(req, newSuperAdminUser())
		req = withSponsorRouteParam(req, "sponsor-to-delete")

		rr := executeRequest(req, http.HandlerFunc(app.deleteSponsorHandler))
		checkResponseCode(t, http.StatusNoContent, rr.Code)

		mockSponsors.AssertExpectations(t)
	})

	t.Run("should return 404 if sponsor not found", func(t *testing.T) {
		mockSponsors.On("Delete", mock.Anything, "nonexistent").Return(store.ErrNotFound).Once()

		req, err := http.NewRequest(http.MethodDelete, "/", nil)
		require.NoError(t, err)
		req = setUserContext(req, newSuperAdminUser())
		req = withSponsorRouteParam(req, "nonexistent")

		rr := executeRequest(req, http.HandlerFunc(app.deleteSponsorHandler))
		checkResponseCode(t, http.StatusNotFound, rr.Code)

		mockSponsors.AssertExpectations(t)
	})
}

func TestUploadLogo(t *testing.T) {
	app := newTestApplication(t)
	mockSponsors := app.store.Sponsors.(*storemock.MockSponsorsStore)

	validBase64 := base64.StdEncoding.EncodeToString([]byte("fake-png-data"))

	t.Run("should upload a logo", func(t *testing.T) {
		sponsor := newTestSponsor("sponsor-1")
		mockSponsors.On("GetByID", mock.Anything, sponsor.ID).Return(&sponsor, nil).Once()
		mockSponsors.On("UpdateLogo", mock.Anything, sponsor.ID, validBase64, "image/png").Return(nil).Once()
		mockSponsors.On("GetByID", mock.Anything, sponsor.ID).Return(&sponsor, nil).Once()

		reqBody := `{"logo_data":"` + validBase64 + `","content_type":"image/png"}`
		req, err := http.NewRequest(http.MethodPut, "/", strings.NewReader(reqBody))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())
		req = withSponsorRouteParam(req, sponsor.ID)

		rr := executeRequest(req, http.HandlerFunc(app.uploadLogoHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct {
			Data store.Sponsor `json:"data"`
		}
		err = json.NewDecoder(rr.Body).Decode(&body)
		require.NoError(t, err)
		assert.Equal(t, sponsor.ID, body.Data.ID)

		mockSponsors.AssertExpectations(t)
	})

	t.Run("should return 404 if sponsor not found", func(t *testing.T) {
		mockSponsors.On("GetByID", mock.Anything, "nonexistent").Return(nil, store.ErrNotFound).Once()

		req, err := http.NewRequest(http.MethodPut, "/", nil)
		require.NoError(t, err)
		req = setUserContext(req, newSuperAdminUser())
		req = withSponsorRouteParam(req, "nonexistent")

		rr := executeRequest(req, http.HandlerFunc(app.uploadLogoHandler))
		checkResponseCode(t, http.StatusNotFound, rr.Code)

		mockSponsors.AssertExpectations(t)
	})

	t.Run("should return 400 for unsupported content type", func(t *testing.T) {
		sponsor := newTestSponsor("sponsor-1")
		mockSponsors.On("GetByID", mock.Anything, sponsor.ID).Return(&sponsor, nil).Once()

		reqBody := `{"logo_data":"` + validBase64 + `","content_type":"application/pdf"}`
		req, err := http.NewRequest(http.MethodPut, "/", strings.NewReader(reqBody))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())
		req = withSponsorRouteParam(req, sponsor.ID)

		rr := executeRequest(req, http.HandlerFunc(app.uploadLogoHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)

		mockSponsors.AssertExpectations(t)
	})

	t.Run("should return 400 for invalid base64", func(t *testing.T) {
		sponsor := newTestSponsor("sponsor-1")
		mockSponsors.On("GetByID", mock.Anything, sponsor.ID).Return(&sponsor, nil).Once()

		reqBody := `{"logo_data":"not-valid-base64!!!","content_type":"image/png"}`
		req, err := http.NewRequest(http.MethodPut, "/", strings.NewReader(reqBody))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())
		req = withSponsorRouteParam(req, sponsor.ID)

		rr := executeRequest(req, http.HandlerFunc(app.uploadLogoHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)

		mockSponsors.AssertExpectations(t)
	})

	t.Run("should return 400 for oversized image", func(t *testing.T) {
		sponsor := newTestSponsor("sponsor-1")
		mockSponsors.On("GetByID", mock.Anything, sponsor.ID).Return(&sponsor, nil).Once()

		oversizedData := make([]byte, maxLogoBytes+1)
		oversizedBase64 := base64.StdEncoding.EncodeToString(oversizedData)

		reqBody := `{"logo_data":"` + oversizedBase64 + `","content_type":"image/png"}`
		req, err := http.NewRequest(http.MethodPut, "/", strings.NewReader(reqBody))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())
		req = withSponsorRouteParam(req, sponsor.ID)

		rr := executeRequest(req, http.HandlerFunc(app.uploadLogoHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)

		mockSponsors.AssertExpectations(t)
	})
}

func protectedSponsorMutationRouter(app *application) chi.Router {
	r := chi.NewRouter()
	r.With(app.AdminSponsorEditPermissionMiddleware).Post("/", app.createSponsorHandler)
	r.With(app.AdminSponsorEditPermissionMiddleware).Put("/{sponsorID}", app.updateSponsorHandler)
	r.With(app.AdminSponsorEditPermissionMiddleware).Delete("/{sponsorID}", app.deleteSponsorHandler)
	r.With(app.AdminSponsorEditPermissionMiddleware).Put("/{sponsorID}/logo", app.uploadLogoHandler)
	return r
}

func TestSponsorMutationPermission(t *testing.T) {
	t.Run("admin receives 403 for create when admin sponsor edits are disabled", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		r := protectedSponsorMutationRouter(app)

		mockSettings.On("GetAdminSponsorEditEnabled", mock.Anything).Return(false, nil).Once()

		body := `{"name":"Acme Corp","tier":"Gold","website_url":"https://acme.com","description":"A sponsor."}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, r)
		checkResponseCode(t, http.StatusForbidden, rr.Code)
		mockSettings.AssertExpectations(t)
	})

	t.Run("admin receives 403 for update when admin sponsor edits are disabled", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		r := protectedSponsorMutationRouter(app)

		mockSettings.On("GetAdminSponsorEditEnabled", mock.Anything).Return(false, nil).Once()

		body := `{"name":"Updated Corp","tier":"Silver"}`
		req, err := http.NewRequest(http.MethodPut, "/sponsor-1", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, r)
		checkResponseCode(t, http.StatusForbidden, rr.Code)
		mockSettings.AssertExpectations(t)
	})

	t.Run("admin receives 403 for delete when admin sponsor edits are disabled", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		r := protectedSponsorMutationRouter(app)

		mockSettings.On("GetAdminSponsorEditEnabled", mock.Anything).Return(false, nil).Once()

		req, err := http.NewRequest(http.MethodDelete, "/sponsor-1", nil)
		require.NoError(t, err)
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, r)
		checkResponseCode(t, http.StatusForbidden, rr.Code)
		mockSettings.AssertExpectations(t)
	})

	t.Run("admin receives 403 for logo upload when admin sponsor edits are disabled", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		r := protectedSponsorMutationRouter(app)

		mockSettings.On("GetAdminSponsorEditEnabled", mock.Anything).Return(false, nil).Once()

		body := `{"logo_data":"aGVsbG8=","content_type":"image/png"}`
		req, err := http.NewRequest(http.MethodPut, "/sponsor-1/logo", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, r)
		checkResponseCode(t, http.StatusForbidden, rr.Code)
		mockSettings.AssertExpectations(t)
	})

	t.Run("admin can create when admin sponsor edits are enabled", func(t *testing.T) {
		app := newTestApplication(t)
		mockSponsors := app.store.Sponsors.(*storemock.MockSponsorsStore)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		r := protectedSponsorMutationRouter(app)

		mockSettings.On("GetAdminSponsorEditEnabled", mock.Anything).Return(true, nil).Once()
		mockSponsors.On("Create", mock.Anything, mock.AnythingOfType("*store.Sponsor")).Return(nil).Once()

		body := `{"name":"Acme Corp","tier":"Gold","website_url":"https://acme.com","description":"A sponsor."}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, r)
		checkResponseCode(t, http.StatusCreated, rr.Code)
		mockSettings.AssertExpectations(t)
		mockSponsors.AssertExpectations(t)
	})

	t.Run("super admin can create when admin sponsor edits are disabled", func(t *testing.T) {
		app := newTestApplication(t)
		mockSponsors := app.store.Sponsors.(*storemock.MockSponsorsStore)
		r := protectedSponsorMutationRouter(app)

		mockSponsors.On("Create", mock.Anything, mock.AnythingOfType("*store.Sponsor")).Return(nil).Once()

		body := `{"name":"Acme Corp","tier":"Gold","website_url":"https://acme.com","description":"A sponsor."}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, r)
		checkResponseCode(t, http.StatusCreated, rr.Code)
		mockSponsors.AssertExpectations(t)
	})
}

func TestGetSponsorEditPermission(t *testing.T) {
	tests := []struct {
		name        string
		user        *store.User
		readSetting bool // the super admin path must not read the setting
		want        bool
	}{
		{"admin with sponsor edits enabled", newAdminUser(), true, true},
		{"admin with sponsor edits disabled", newAdminUser(), true, false},
		{"super admin always allowed", newSuperAdminUser(), false, true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			app := newTestApplication(t)
			mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
			if tt.readSetting {
				mockSettings.On("GetAdminSponsorEditEnabled", mock.Anything).Return(tt.want, nil).Once()
			}

			req, err := http.NewRequest(http.MethodGet, "/", nil)
			require.NoError(t, err)
			req = setUserContext(req, tt.user)

			rr := executeRequest(req, http.HandlerFunc(app.getSponsorEditPermissionHandler))
			checkResponseCode(t, http.StatusOK, rr.Code)

			var body struct {
				Data SponsorEditPermissionResponse `json:"data"`
			}
			require.NoError(t, json.NewDecoder(rr.Body).Decode(&body))
			assert.Equal(t, tt.want, body.Data.Enabled)
			mockSettings.AssertExpectations(t)
		})
	}
}

func TestUpdateSponsorTierOrder(t *testing.T) {
	put := func(app *application, body string) *httptest.ResponseRecorder {
		req, err := http.NewRequest(http.MethodPut, "/", strings.NewReader(body))
		require.NoError(t, err)
		req = setUserContext(req, newAdminUser())
		return executeRequest(req, http.HandlerFunc(app.updateSponsorTierOrderHandler))
	}

	t.Run("trims and saves the order", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		mockSettings.On("SetSponsorTierOrder", mock.Anything, []string{"Gold", "Also Thanking"}).Return(nil).Once()

		rr := put(app, `{"tiers":[" Gold ","Also Thanking"]}`)
		checkResponseCode(t, http.StatusOK, rr.Code)
		mockSettings.AssertExpectations(t)
	})

	for name, body := range map[string]string{
		"duplicate": `{"tiers":["Gold"," Gold"]}`,
		"blank":     `{"tiers":["Gold","  "]}`,
		"too long":  `{"tiers":["` + strings.Repeat("x", 51) + `"]}`,
	} {
		t.Run("rejects "+name, func(t *testing.T) {
			app := newTestApplication(t)
			rr := put(app, body)
			checkResponseCode(t, http.StatusBadRequest, rr.Code)
		})
	}
}

func TestRenameSponsorTier(t *testing.T) {
	post := func(app *application, body string) *httptest.ResponseRecorder {
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req = setUserContext(req, newAdminUser())
		return executeRequest(req, http.HandlerFunc(app.renameSponsorTierHandler))
	}

	t.Run("renames sponsors and keeps the tier's place in the order", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		mockSponsors := app.store.Sponsors.(*storemock.MockSponsorsStore)
		mockSettings.On("GetSponsorTierOrder", mock.Anything).Return([]string{"Gold", "Other Sponsors", "Also Thanking"}, nil).Once()
		mockSponsors.On("RenameTier", mock.Anything, "Other Sponsors", "Partners").Return(nil).Once()
		mockSettings.On("SetSponsorTierOrder", mock.Anything, []string{"Gold", "Partners", "Also Thanking"}).Return(nil).Once()

		rr := post(app, `{"from":"Other Sponsors","to":" Partners "}`)
		checkResponseCode(t, http.StatusOK, rr.Code)
		mockSettings.AssertExpectations(t)
		mockSponsors.AssertExpectations(t)
	})

	t.Run("allows a change of case only", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		mockSettings.On("GetSponsorTierOrder", mock.Anything).Return([]string{"gold"}, nil).Once()
		app.store.Sponsors.(*storemock.MockSponsorsStore).On("RenameTier", mock.Anything, "gold", "Gold").Return(nil).Once()
		mockSettings.On("SetSponsorTierOrder", mock.Anything, []string{"Gold"}).Return(nil).Once()

		rr := post(app, `{"from":"gold","to":"Gold"}`)
		checkResponseCode(t, http.StatusOK, rr.Code)
	})

	t.Run("refuses a name already in the order", func(t *testing.T) {
		app := newTestApplication(t)
		app.store.Settings.(*storemock.MockSettingsStore).On("GetSponsorTierOrder", mock.Anything).Return([]string{"Gold", "Silver"}, nil).Once()

		rr := post(app, `{"from":"Silver","to":"gold"}`)
		checkResponseCode(t, http.StatusConflict, rr.Code)
	})

	t.Run("refuses a name a sponsor already uses", func(t *testing.T) {
		app := newTestApplication(t)
		app.store.Settings.(*storemock.MockSettingsStore).On("GetSponsorTierOrder", mock.Anything).Return([]string{"Silver"}, nil).Once()
		app.store.Sponsors.(*storemock.MockSponsorsStore).On("RenameTier", mock.Anything, "Silver", "Food").Return(store.ErrConflict).Once()

		rr := post(app, `{"from":"Silver","to":"Food"}`)
		checkResponseCode(t, http.StatusConflict, rr.Code)
	})

	for name, body := range map[string]string{
		"same name": `{"from":"Gold","to":" Gold "}`,
		"blank":     `{"from":"Gold","to":"  "}`,
	} {
		t.Run("rejects "+name, func(t *testing.T) {
			rr := post(newTestApplication(t), body)
			checkResponseCode(t, http.StatusBadRequest, rr.Code)
		})
	}
}
