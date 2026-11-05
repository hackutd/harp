package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"cloud.google.com/go/storage"
	"github.com/hackutd/harp/internal/gcs"
	"github.com/hackutd/harp/internal/store"
	"github.com/hackutd/harp/internal/store/storemock"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

const testTicketAppID = "0b6f2c1e-4d6a-4f43-9a51-2a8f0c9d7e11"

func acceptedTicketApp() *store.Application {
	released := store.StatusAccepted
	return &store.Application{
		ID:             testTicketAppID,
		UserID:         "user-1",
		Status:         store.StatusAccepted,
		ReleasedStatus: &released,
		Responses:      json.RawMessage(`{"first_name":" Ada ","last_name":"<Lovelace>"}`),
	}
}

func TestShareTicketUploadURL(t *testing.T) {
	t.Run("signs the application's image path and returns the share link", func(t *testing.T) {
		app := newTestApplication(t)
		app.config.frontendURL = "https://harp.example.com"
		app.store.Application.(*storemock.MockApplicationStore).On("GetByUserID", mock.Anything, "user-1").Return(acceptedTicketApp(), nil).Once()
		app.store.Settings.(*storemock.MockSettingsStore).On("GetHackathonName", mock.Anything).Return("HackUTD Zero Day", nil).Once()
		mockGCS := app.gcsClient.(*gcs.MockClient)
		mockGCS.On("GenerateImageUploadURL", mock.Anything,
			"hackathons/hackutd-zero-day/share-tickets/"+testTicketAppID+".jpg", "image/jpeg").
			Return("https://upload.example.com", nil).Once()

		req := setUserContext(httptest.NewRequest(http.MethodPost, "/", nil), newTestUser())
		rr := executeRequest(req, http.HandlerFunc(app.generateShareTicketUploadURLHandler))

		checkResponseCode(t, http.StatusOK, rr.Code)
		var body struct{ Data ShareTicketUploadURLResponse }
		require.NoError(t, json.NewDecoder(rr.Body).Decode(&body))
		assert.Equal(t, "https://harp.example.com/t/"+testTicketAppID, body.Data.ShareURL)
		mockGCS.AssertExpectations(t)
	})

	t.Run("refuses an acceptance that isn't released yet", func(t *testing.T) {
		app := newTestApplication(t)
		a := acceptedTicketApp()
		a.ReleasedStatus = nil
		app.store.Application.(*storemock.MockApplicationStore).On("GetByUserID", mock.Anything, "user-1").Return(a, nil).Once()
		app.store.WalkIns.(*storemock.MockWalkInsStore).On("State", mock.Anything, "user-1").Return(store.WalkInNone, nil).Once()

		req := setUserContext(httptest.NewRequest(http.MethodPost, "/", nil), newTestUser())
		rr := executeRequest(req, http.HandlerFunc(app.generateShareTicketUploadURLHandler))
		checkResponseCode(t, http.StatusForbidden, rr.Code)
	})

	t.Run("allows a promoted walk-in to share an unreleased acceptance", func(t *testing.T) {
		app := newTestApplication(t)
		app.config.frontendURL = "https://harp.example.com"
		a := acceptedTicketApp()
		a.ReleasedStatus = nil
		app.store.Application.(*storemock.MockApplicationStore).On("GetByUserID", mock.Anything, "user-1").Return(a, nil).Once()
		app.store.WalkIns.(*storemock.MockWalkInsStore).On("State", mock.Anything, "user-1").Return(store.WalkInPromoted, nil).Once()
		app.store.Settings.(*storemock.MockSettingsStore).On("GetHackathonName", mock.Anything).Return("HackUTD Zero Day", nil).Once()
		mockGCS := app.gcsClient.(*gcs.MockClient)
		mockGCS.On("GenerateImageUploadURL", mock.Anything,
			"hackathons/hackutd-zero-day/share-tickets/"+testTicketAppID+".jpg", "image/jpeg").
			Return("https://upload.example.com", nil).Once()

		req := setUserContext(httptest.NewRequest(http.MethodPost, "/", nil), newTestUser())
		rr := executeRequest(req, http.HandlerFunc(app.generateShareTicketUploadURLHandler))

		checkResponseCode(t, http.StatusOK, rr.Code)
		var body struct{ Data ShareTicketUploadURLResponse }
		require.NoError(t, json.NewDecoder(rr.Body).Decode(&body))
		assert.Equal(t, "https://harp.example.com/t/"+testTicketAppID, body.Data.ShareURL)
		mockGCS.AssertExpectations(t)
	})
}

func TestShareTicketPage(t *testing.T) {
	t.Run("serves escaped Open Graph tags for an accepted hacker", func(t *testing.T) {
		app := newTestApplication(t)
		app.config.frontendURL = "https://harp.example.com"
		app.store.Application.(*storemock.MockApplicationStore).On("GetByID", mock.Anything, testTicketAppID).Return(acceptedTicketApp(), nil).Once()
		app.store.Settings.(*storemock.MockSettingsStore).On("GetHackathonName", mock.Anything).Return("HackUTD Zero Day", nil).Once()

		rr := executeRequest(httptest.NewRequest(http.MethodGet, "/t/"+testTicketAppID, nil), app.mount())

		checkResponseCode(t, http.StatusOK, rr.Code)
		page := rr.Body.String()
		assert.Contains(t, page, `<meta property="og:title" content="Ada &lt;Lovelace&gt; is going to HackUTD Zero Day">`)
		assert.Contains(t, page, `content="https://harp.example.com/t/`+testTicketAppID+`/ticket.jpg"`)
		assert.Contains(t, page, `url=/ticket/`+testTicketAppID+`"`)
	})

	t.Run("sends dead links to the portal", func(t *testing.T) {
		app := newTestApplication(t)
		rejected := acceptedTicketApp()
		released := store.StatusRejected
		rejected.ReleasedStatus = &released
		app.store.Application.(*storemock.MockApplicationStore).On("GetByID", mock.Anything, testTicketAppID).Return(rejected, nil).Once()
		app.store.WalkIns.(*storemock.MockWalkInsStore).On("State", mock.Anything, "user-1").Return(store.WalkInNone, nil).Once()

		for _, path := range []string{"/t/" + testTicketAppID, "/t/not-a-uuid"} {
			rr := executeRequest(httptest.NewRequest(http.MethodGet, path, nil), app.mount())
			checkResponseCode(t, http.StatusFound, rr.Code)
			assert.Equal(t, "/", rr.Header().Get("Location"))
		}
	})
}

func TestSharedTicket(t *testing.T) {
	t.Run("returns the ticket's name and the dates", func(t *testing.T) {
		app := newTestApplication(t)
		start, end := "2026-11-07", "2026-11-08"
		app.store.Application.(*storemock.MockApplicationStore).On("GetByID", mock.Anything, testTicketAppID).Return(acceptedTicketApp(), nil).Once()
		app.store.Settings.(*storemock.MockSettingsStore).On("GetHackathonDateRange", mock.Anything).Return(store.HackathonDateRange{StartDate: &start, EndDate: &end}, nil).Once()

		rr := executeRequest(httptest.NewRequest(http.MethodGet, "/v1/tickets/"+testTicketAppID, nil), app.mount())

		checkResponseCode(t, http.StatusOK, rr.Code)
		var body struct{ Data SharedTicketResponse }
		require.NoError(t, json.NewDecoder(rr.Body).Decode(&body))
		assert.Equal(t, SharedTicketResponse{FirstName: "Ada", Name: "Ada <Lovelace>", StartDate: &start, EndDate: &end}, body.Data)
	})

	t.Run("404s for an unreleased non-walk-in acceptance", func(t *testing.T) {
		app := newTestApplication(t)
		unreleased := acceptedTicketApp()
		unreleased.ReleasedStatus = nil
		app.store.Application.(*storemock.MockApplicationStore).On("GetByID", mock.Anything, testTicketAppID).Return(unreleased, nil).Once()
		app.store.WalkIns.(*storemock.MockWalkInsStore).On("State", mock.Anything, "user-1").Return(store.WalkInNone, nil).Once()

		for _, id := range []string{testTicketAppID, "not-a-uuid"} {
			rr := executeRequest(httptest.NewRequest(http.MethodGet, "/v1/tickets/"+id, nil), app.mount())
			checkResponseCode(t, http.StatusNotFound, rr.Code)
		}
	})

	t.Run("resolves the public ticket for a promoted walk-in", func(t *testing.T) {
		app := newTestApplication(t)
		start, end := "2026-11-07", "2026-11-08"
		unreleased := acceptedTicketApp()
		unreleased.ReleasedStatus = nil
		app.store.Application.(*storemock.MockApplicationStore).On("GetByID", mock.Anything, testTicketAppID).Return(unreleased, nil).Once()
		app.store.WalkIns.(*storemock.MockWalkInsStore).On("State", mock.Anything, "user-1").Return(store.WalkInPromoted, nil).Once()
		app.store.Settings.(*storemock.MockSettingsStore).On("GetHackathonDateRange", mock.Anything).
			Return(store.HackathonDateRange{StartDate: &start, EndDate: &end}, nil).Once()

		rr := executeRequest(httptest.NewRequest(http.MethodGet, "/v1/tickets/"+testTicketAppID, nil), app.mount())

		checkResponseCode(t, http.StatusOK, rr.Code)
		var body struct{ Data SharedTicketResponse }
		require.NoError(t, json.NewDecoder(rr.Body).Decode(&body))
		assert.Equal(t, "Ada", body.Data.FirstName)
	})
}

func TestShareTicketImage(t *testing.T) {
	setup := func(t *testing.T) (*application, *gcs.MockClient) {
		app := newTestApplication(t)
		app.store.Application.(*storemock.MockApplicationStore).On("GetByID", mock.Anything, testTicketAppID).Return(acceptedTicketApp(), nil).Once()
		app.store.Settings.(*storemock.MockSettingsStore).On("GetHackathonName", mock.Anything).Return("HackUTD Zero Day", nil).Once()
		return app, app.gcsClient.(*gcs.MockClient)
	}
	path := "hackathons/hackutd-zero-day/share-tickets/" + testTicketAppID + ".jpg"

	t.Run("streams the uploaded snapshot", func(t *testing.T) {
		app, mockGCS := setup(t)
		jpeg := "\xFF\xD8\xFF\xE0jpeg"
		mockGCS.On("OpenObject", mock.Anything, path).Return(io.NopCloser(strings.NewReader(jpeg)), nil).Once()

		rr := executeRequest(httptest.NewRequest(http.MethodGet, "/t/"+testTicketAppID+"/ticket.jpg", nil), app.mount())

		checkResponseCode(t, http.StatusOK, rr.Code)
		assert.Equal(t, "image/jpeg", rr.Header().Get("Content-Type"))
		assert.Equal(t, "nosniff", rr.Header().Get("X-Content-Type-Options"))
		assert.Equal(t, "default-src 'none'; sandbox", rr.Header().Get("Content-Security-Policy"))
		assert.Equal(t, jpeg, rr.Body.String())
	})

	t.Run("refuses an upload that isn't a JPEG", func(t *testing.T) {
		app, mockGCS := setup(t)
		mockGCS.On("OpenObject", mock.Anything, path).Return(io.NopCloser(strings.NewReader("<html><script>alert(1)</script>")), nil).Once()

		rr := executeRequest(httptest.NewRequest(http.MethodGet, "/t/"+testTicketAppID+"/ticket.jpg", nil), app.mount())

		checkResponseCode(t, http.StatusNotFound, rr.Code)
		assert.NotContains(t, rr.Body.String(), "<script>")
	})

	t.Run("404s before anything was uploaded", func(t *testing.T) {
		app, mockGCS := setup(t)
		mockGCS.On("OpenObject", mock.Anything, path).Return(nil, storage.ErrObjectNotExist).Once()

		rr := executeRequest(httptest.NewRequest(http.MethodGet, "/t/"+testTicketAppID+"/ticket.jpg", nil), app.mount())
		checkResponseCode(t, http.StatusNotFound, rr.Code)
	})
}

func TestShareTicketsAreResetWithTheHackathon(t *testing.T) {
	assert.True(t, isHackathonUploadPath("hackathons/hackutd-zero-day/share-tickets/"+testTicketAppID+".jpg"))
	assert.False(t, isHackathonUploadPath("profile-photos/user-1/x.jpg"))
}
