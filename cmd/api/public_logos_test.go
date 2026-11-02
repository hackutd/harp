package main

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"

	"github.com/hackutd/harp/internal/store"
	"github.com/hackutd/harp/internal/store/storemock"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

var testLogoBytes = []byte{0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A}

func testLogoUpdatedAt() time.Time {
	return time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)
}

func testSponsorWithLogo() *store.Sponsor {
	return &store.Sponsor{
		ID:              "sponsor-1",
		Name:            "Acme",
		Tier:            "gold",
		LogoData:        base64.StdEncoding.EncodeToString(testLogoBytes),
		LogoContentType: "image/png",
		HasLogo:         true,
		WebsiteURL:      "https://acme.example",
		DisplayOrder:    1,
		CreatedAt:       testLogoUpdatedAt(),
		UpdatedAt:       testLogoUpdatedAt(),
	}
}

func TestGetPublicSponsorsLogoURL(t *testing.T) {
	t.Run("returns logo_url instead of inline logo data", func(t *testing.T) {
		app := newTestApplication(t)
		mockSponsors := app.store.Sponsors.(*storemock.MockSponsorsStore)
		mux := app.mount()

		withLogo := testSponsorWithLogo()
		noLogo := &store.Sponsor{ID: "sponsor-2", Name: "NoLogo", Tier: "silver", DisplayOrder: 2}
		mockSponsors.On("List", mock.Anything).Return([]store.Sponsor{*withLogo, *noLogo}, nil).Once()
		app.store.Settings.(*storemock.MockSettingsStore).On("GetSponsorTierOrder", mock.Anything).Return(store.DefaultSponsorTierOrder, nil).Once()

		req, err := http.NewRequest(http.MethodGet, "/v1/public/sponsors", nil)
		require.NoError(t, err)
		req.Header.Set("X-API-Key", "test-api-key")

		rr := executeRequest(req, mux)
		checkResponseCode(t, http.StatusOK, rr.Code)

		var raw struct {
			Data struct {
				Sponsors []map[string]json.RawMessage `json:"sponsors"`
			} `json:"data"`
		}
		require.NoError(t, json.Unmarshal(rr.Body.Bytes(), &raw))
		require.Len(t, raw.Data.Sponsors, 2)

		for _, s := range raw.Data.Sponsors {
			assert.NotContains(t, s, "logo_data")
			assert.NotContains(t, s, "logo_content_type")
			assert.Contains(t, s, "logo_url")
		}

		var body struct {
			Data PublicSponsorListResponse `json:"data"`
		}
		require.NoError(t, json.Unmarshal(rr.Body.Bytes(), &body))
		wantURL := "http://localhost:8080/v1/public/sponsors/sponsor-1/logo?v=" +
			strconv.FormatInt(testLogoUpdatedAt().Unix(), 10)
		assert.Equal(t, wantURL, body.Data.Sponsors[0].LogoURL)
		assert.Equal(t, "", body.Data.Sponsors[1].LogoURL)

		mockSponsors.AssertExpectations(t)
	})

	t.Run("returns 500 on store error", func(t *testing.T) {
		app := newTestApplication(t)
		mockSponsors := app.store.Sponsors.(*storemock.MockSponsorsStore)
		mux := app.mount()

		mockSponsors.On("List", mock.Anything).Return(nil, errors.New("db error")).Once()

		req, err := http.NewRequest(http.MethodGet, "/v1/public/sponsors", nil)
		require.NoError(t, err)
		req.Header.Set("X-API-Key", "test-api-key")

		rr := executeRequest(req, mux)
		checkResponseCode(t, http.StatusInternalServerError, rr.Code)

		mockSponsors.AssertExpectations(t)
	})
}

func TestGetPublicTracks(t *testing.T) {
	get := func(t *testing.T, app *application, sponsors []store.Sponsor, tierOrder []string) *httptest.ResponseRecorder {
		t.Helper()
		app.store.Sponsors.(*storemock.MockSponsorsStore).On("List", mock.Anything).Return(sponsors, nil).Once()
		app.store.Settings.(*storemock.MockSettingsStore).On("GetSponsorTierOrder", mock.Anything).Return(tierOrder, nil).Once()

		req, err := http.NewRequest(http.MethodGet, "/v1/public/tracks", nil)
		require.NoError(t, err)
		req.Header.Set("X-API-Key", "test-api-key")
		rr := executeRequest(req, app.mount())
		checkResponseCode(t, http.StatusOK, rr.Code)
		return rr
	}

	t.Run("lists sponsors with a challenge, hidden ones included, in wall order", func(t *testing.T) {
		app := newTestApplication(t)
		sponsor := func(id, tier, title string, hidden bool) store.Sponsor {
			return store.Sponsor{ID: id, Name: id, Tier: tier, ChallengeTitle: title, Hidden: hidden, DisplayOrder: 7}
		}
		rr := get(t, app, []store.Sponsor{
			sponsor("hackutd", "HackUTD", "Best Overall", true),
			sponsor("gold", "Gold", "Best Fintech", false),
			sponsor("no-challenge", "Title", "", false),
			sponsor("title", "Title", "Best Mobile", false),
		}, []string{"Title", "Gold"})

		var body struct {
			Data PublicTrackListResponse `json:"data"`
		}
		require.NoError(t, json.Unmarshal(rr.Body.Bytes(), &body))
		var got []string
		for i, tr := range body.Data.Tracks {
			assert.Equal(t, i, tr.DisplayOrder, "display_order is the position, so the site's sort keeps wall order")
			assert.Equal(t, tr.ID, tr.SponsorName)
			assert.Equal(t, tr.ID == "hackutd", tr.Organizer, "hidden rows are organizer tracks")
			got = append(got, tr.ID+":"+tr.Title)
		}
		assert.Equal(t, []string{"title:Best Mobile", "gold:Best Fintech", "hackutd:Best Overall"}, got)
	})

	t.Run("links the sponsor's logo and never inlines it", func(t *testing.T) {
		app := newTestApplication(t)
		withLogo := testSponsorWithLogo()
		withLogo.ChallengeTitle = "Best Use of Acme"
		withLogo.ChallengeStatement = "Build with Acme."
		withLogo.ChallengeResourcesURL = "https://acme.example/docs"
		withLogo.ChallengePrizes = store.TrackPrizes{{Place: "1st", Prize: "Widget"}}
		noLogo := store.Sponsor{ID: "sponsor-2", Name: "NoLogo", Tier: "silver", ChallengeTitle: "Best Hack"}
		rr := get(t, app, []store.Sponsor{*withLogo, noLogo}, store.DefaultSponsorTierOrder)

		var raw struct {
			Data struct {
				Tracks []map[string]json.RawMessage `json:"tracks"`
			} `json:"data"`
		}
		require.NoError(t, json.Unmarshal(rr.Body.Bytes(), &raw))
		require.Len(t, raw.Data.Tracks, 2)
		for _, tr := range raw.Data.Tracks {
			assert.NotContains(t, tr, "logo_data")
			assert.Contains(t, tr, "logo_url")
		}
		assert.JSONEq(t, `[]`, string(raw.Data.Tracks[1]["prizes"]))

		var body struct {
			Data PublicTrackListResponse `json:"data"`
		}
		require.NoError(t, json.Unmarshal(rr.Body.Bytes(), &body))
		first := body.Data.Tracks[0]
		assert.Equal(t, "http://localhost:8080/v1/public/sponsors/sponsor-1/logo?v="+
			strconv.FormatInt(testLogoUpdatedAt().Unix(), 10), first.LogoURL)
		assert.Equal(t, "Acme", first.SponsorName)
		assert.Equal(t, "Build with Acme.", first.Description)
		assert.Equal(t, "https://acme.example/docs", first.ResourcesURL)
		assert.Equal(t, store.TrackPrizes{{Place: "1st", Prize: "Widget"}}, first.Prizes)
		assert.Equal(t, "", body.Data.Tracks[1].LogoURL)
	})

	t.Run("returns an empty list when no sponsor has a challenge", func(t *testing.T) {
		app := newTestApplication(t)
		rr := get(t, app, []store.Sponsor{{ID: "s", Name: "S", Tier: "Gold"}}, store.DefaultSponsorTierOrder)
		assert.JSONEq(t, `{"data":{"tracks":[]}}`, rr.Body.String())
	})
}

func TestGetPublicSponsorLogo(t *testing.T) {
	version := strconv.FormatInt(testLogoUpdatedAt().Unix(), 10)

	t.Run("serves image bytes without API key", func(t *testing.T) {
		app := newTestApplication(t)
		mockSponsors := app.store.Sponsors.(*storemock.MockSponsorsStore)
		mux := app.mount()

		mockSponsors.On("GetByID", mock.Anything, "sponsor-1").Return(testSponsorWithLogo(), nil).Once()

		req, err := http.NewRequest(http.MethodGet, "/v1/public/sponsors/sponsor-1/logo?v="+version, nil)
		require.NoError(t, err)

		rr := executeRequest(req, mux)
		checkResponseCode(t, http.StatusOK, rr.Code)
		assert.Equal(t, "image/png", rr.Header().Get("Content-Type"))
		assert.Equal(t, "public, max-age=31536000, immutable", rr.Header().Get("Cache-Control"))
		assert.Equal(t, `"`+version+`"`, rr.Header().Get("ETag"))
		assert.Equal(t, "nosniff", rr.Header().Get("X-Content-Type-Options"))
		assert.Equal(t, testLogoBytes, rr.Body.Bytes())

		mockSponsors.AssertExpectations(t)
	})

	t.Run("is not immutable when version is missing or stale", func(t *testing.T) {
		app := newTestApplication(t)
		mockSponsors := app.store.Sponsors.(*storemock.MockSponsorsStore)
		mux := app.mount()

		mockSponsors.On("GetByID", mock.Anything, "sponsor-1").Return(testSponsorWithLogo(), nil).Twice()

		for _, path := range []string{
			"/v1/public/sponsors/sponsor-1/logo",
			"/v1/public/sponsors/sponsor-1/logo?v=123",
		} {
			req, err := http.NewRequest(http.MethodGet, path, nil)
			require.NoError(t, err)

			rr := executeRequest(req, mux)
			checkResponseCode(t, http.StatusOK, rr.Code)
			assert.Equal(t, "public, max-age=300", rr.Header().Get("Cache-Control"), path)
			assert.Equal(t, testLogoBytes, rr.Body.Bytes())
		}

		mockSponsors.AssertExpectations(t)
	})

	t.Run("returns 304 when If-None-Match matches", func(t *testing.T) {
		app := newTestApplication(t)
		mockSponsors := app.store.Sponsors.(*storemock.MockSponsorsStore)
		mux := app.mount()

		mockSponsors.On("GetByID", mock.Anything, "sponsor-1").Return(testSponsorWithLogo(), nil).Once()

		req, err := http.NewRequest(http.MethodGet, "/v1/public/sponsors/sponsor-1/logo?v="+version, nil)
		require.NoError(t, err)
		req.Header.Set("If-None-Match", `"`+version+`"`)

		rr := executeRequest(req, mux)
		checkResponseCode(t, http.StatusNotModified, rr.Code)
		assert.Empty(t, rr.Body.Bytes())
		assert.Equal(t, `"`+version+`"`, rr.Header().Get("ETag"))

		mockSponsors.AssertExpectations(t)
	})

	t.Run("returns 404 when sponsor has no logo", func(t *testing.T) {
		app := newTestApplication(t)
		mockSponsors := app.store.Sponsors.(*storemock.MockSponsorsStore)
		mux := app.mount()

		mockSponsors.On("GetByID", mock.Anything, "sponsor-2").Return(&store.Sponsor{ID: "sponsor-2", Name: "NoLogo"}, nil).Once()

		req, err := http.NewRequest(http.MethodGet, "/v1/public/sponsors/sponsor-2/logo", nil)
		require.NoError(t, err)

		rr := executeRequest(req, mux)
		checkResponseCode(t, http.StatusNotFound, rr.Code)

		mockSponsors.AssertExpectations(t)
	})

	t.Run("returns 404 when sponsor does not exist", func(t *testing.T) {
		app := newTestApplication(t)
		mockSponsors := app.store.Sponsors.(*storemock.MockSponsorsStore)
		mux := app.mount()

		mockSponsors.On("GetByID", mock.Anything, "missing").Return(nil, store.ErrNotFound).Once()

		req, err := http.NewRequest(http.MethodGet, "/v1/public/sponsors/missing/logo", nil)
		require.NoError(t, err)

		rr := executeRequest(req, mux)
		checkResponseCode(t, http.StatusNotFound, rr.Code)

		mockSponsors.AssertExpectations(t)
	})

	t.Run("returns 500 on store error", func(t *testing.T) {
		app := newTestApplication(t)
		mockSponsors := app.store.Sponsors.(*storemock.MockSponsorsStore)
		mux := app.mount()

		mockSponsors.On("GetByID", mock.Anything, "sponsor-1").Return(nil, errors.New("db error")).Once()

		req, err := http.NewRequest(http.MethodGet, "/v1/public/sponsors/sponsor-1/logo", nil)
		require.NoError(t, err)

		rr := executeRequest(req, mux)
		checkResponseCode(t, http.StatusInternalServerError, rr.Code)

		mockSponsors.AssertExpectations(t)
	})
}
