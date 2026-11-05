package main

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/hackutd/harp/internal/store"
	"github.com/hackutd/harp/internal/store/storemock"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

const boothSponsorID = "6f1c2a4e-8d3b-4f5a-9c7e-1b2d3e4f5a6b"

func boothSponsor() *store.Sponsor {
	return &store.Sponsor{ID: boothSponsorID, Name: "Acme", Tier: "gold"}
}

func decodeBooth(t *testing.T, body []byte) DirectoryBoothResponse {
	t.Helper()
	var resp struct {
		Data DirectoryBoothResponse `json:"data"`
	}
	require.NoError(t, json.Unmarshal(body, &resp))
	return resp.Data
}

func TestDirectoryBooth(t *testing.T) {
	t.Run("a hacker sees whether they shared", func(t *testing.T) {
		app := newTestApplication(t)
		mockDir := app.store.Directory.(*storemock.MockDirectoryStore)
		mockSponsors := app.store.Sponsors.(*storemock.MockSponsorsStore)
		memberOf(mockDir, "user-1")
		mockSponsors.On("GetByID", mock.Anything, boothSponsorID).Return(boothSponsor(), nil).Once()
		mockSponsors.On("HasSharedBooth", mock.Anything, boothSponsorID, "user-1").Return(true, nil).Once()

		req, _ := http.NewRequest(http.MethodGet, "/sponsors/"+boothSponsorID, nil)
		rr := executeRequest(setUserContext(req, newTestUser()), directoryRouter(app))
		checkResponseCode(t, http.StatusOK, rr.Code)
		booth := decodeBooth(t, rr.Body.Bytes())
		assert.Equal(t, "Acme", booth.Name)
		assert.True(t, booth.Shared)
		mockSponsors.AssertExpectations(t)
	})

	t.Run("404 for a malformed sponsor ID", func(t *testing.T) {
		app := newTestApplication(t)
		memberOf(app.store.Directory.(*storemock.MockDirectoryStore), "user-1")

		req, _ := http.NewRequest(http.MethodGet, "/sponsors/not-a-uuid", nil)
		rr := executeRequest(setUserContext(req, newTestUser()), directoryRouter(app))
		checkResponseCode(t, http.StatusNotFound, rr.Code)
	})

	t.Run("a hacker shares and unshares", func(t *testing.T) {
		for _, tc := range []struct {
			method string
			call   string
		}{{http.MethodPut, "ShareBooth"}, {http.MethodDelete, "UnshareBooth"}} {
			app := newTestApplication(t)
			mockSponsors := app.store.Sponsors.(*storemock.MockSponsorsStore)
			memberOf(app.store.Directory.(*storemock.MockDirectoryStore), "user-1")
			mockSponsors.On(tc.call, mock.Anything, boothSponsorID, "user-1").Return(nil).Once()
			mockSponsors.On("GetByID", mock.Anything, boothSponsorID).Return(boothSponsor(), nil).Once()
			mockSponsors.On("HasSharedBooth", mock.Anything, boothSponsorID, "user-1").Return(tc.method == http.MethodPut, nil).Once()

			req, _ := http.NewRequest(tc.method, "/sponsors/"+boothSponsorID+"/share", nil)
			rr := executeRequest(setUserContext(req, newTestUser()), directoryRouter(app))
			checkResponseCode(t, http.StatusOK, rr.Code)
			assert.Equal(t, tc.method == http.MethodPut, decodeBooth(t, rr.Body.Bytes()).Shared)
			mockSponsors.AssertExpectations(t)
		}
	})

	t.Run("404 when sharing with an unknown sponsor", func(t *testing.T) {
		app := newTestApplication(t)
		mockSponsors := app.store.Sponsors.(*storemock.MockSponsorsStore)
		memberOf(app.store.Directory.(*storemock.MockDirectoryStore), "user-1")
		mockSponsors.On("ShareBooth", mock.Anything, boothSponsorID, "user-1").Return(store.ErrNotFound).Once()

		req, _ := http.NewRequest(http.MethodPut, "/sponsors/"+boothSponsorID+"/share", nil)
		rr := executeRequest(setUserContext(req, newTestUser()), directoryRouter(app))
		checkResponseCode(t, http.StatusNotFound, rr.Code)
		mockSponsors.AssertExpectations(t)
	})

	t.Run("403 for a hacker who hasn't checked in", func(t *testing.T) {
		app := newTestApplication(t)
		mockSponsors := app.store.Sponsors.(*storemock.MockSponsorsStore)
		memberOf(app.store.Directory.(*storemock.MockDirectoryStore), "user-1")
		mockSponsors.On("ShareBooth", mock.Anything, boothSponsorID, "user-1").Return(store.ErrNotCheckedIn).Once()

		req, _ := http.NewRequest(http.MethodPut, "/sponsors/"+boothSponsorID+"/share", nil)
		rr := executeRequest(setUserContext(req, newTestUser()), directoryRouter(app))
		checkResponseCode(t, http.StatusForbidden, rr.Code)
		mockSponsors.AssertExpectations(t)
	})

	t.Run("403 for an organizer, who has no application to share", func(t *testing.T) {
		app := newTestApplication(t)
		mockSponsors := app.store.Sponsors.(*storemock.MockSponsorsStore)
		app.store.Directory.(*storemock.MockDirectoryStore).On("GetStatus", mock.Anything, "admin-1").Return(&store.DirectoryStatus{}, nil).Once()

		req, _ := http.NewRequest(http.MethodPut, "/sponsors/"+boothSponsorID+"/share", nil)
		rr := executeRequest(setUserContext(req, newAdminUser()), directoryRouter(app))
		checkResponseCode(t, http.StatusForbidden, rr.Code)
		mockSponsors.AssertNotCalled(t, "ShareBooth", mock.Anything, boothSponsorID, "admin-1")
	})
}
