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

func TestDirectoryTeams(t *testing.T) {
	t.Run("members are grouped under their teams", func(t *testing.T) {
		app := newTestApplication(t)
		mockDir := app.store.Directory.(*storemock.MockDirectoryStore)
		memberOf(mockDir, "user-1")
		teams := []store.DirectoryTeam{{ID: "team-a", Name: "Alpha", Size: 3}, {ID: "team-b", Name: "Beta", Size: 4, Full: true}}
		mockDir.On("ListTeams", mock.Anything, "user-1", false, "al", directoryTeamsPageSize, 12).Return(teams, 14, nil).Once()
		teamA, teamB := "team-a", "team-b"
		mockDir.On("ListMembers", mock.Anything, "user-1", false,
			store.DirectoryFilter{TeamIDs: []string{"team-a", "team-b"}, Limit: 2 * store.TeamMaxSize}).
			Return([]store.DirectoryMember{
				{UserID: "u-a1", TeamID: &teamA},
				{UserID: "u-b1", TeamID: &teamB},
				{UserID: "u-a2", TeamID: &teamA},
			}, 3, nil).Once()

		req, _ := http.NewRequest(http.MethodGet, "/teams?q=al&offset=12", nil)
		rr := executeRequest(setUserContext(req, newTestUser()), directoryRouter(app))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var resp struct {
			Data DirectoryTeamsResponse `json:"data"`
		}
		require.NoError(t, json.Unmarshal(rr.Body.Bytes(), &resp))
		require.Len(t, resp.Data.Teams, 2)
		assert.Equal(t, 14, resp.Data.Total)
		alpha, beta := resp.Data.Teams[0], resp.Data.Teams[1]
		require.Len(t, alpha.Members, 2)
		assert.Equal(t, "u-a1", alpha.Members[0].UserID)
		assert.Equal(t, "u-a2", alpha.Members[1].UserID)
		assert.Equal(t, 3, alpha.Size)
		require.Len(t, beta.Members, 1)
		assert.True(t, beta.Full)
		mockDir.AssertExpectations(t)
	})

	t.Run("no teams skips the member lookup", func(t *testing.T) {
		app := newTestApplication(t)
		mockDir := app.store.Directory.(*storemock.MockDirectoryStore)
		memberOf(mockDir, "user-1")
		mockDir.On("ListTeams", mock.Anything, "user-1", false, "", directoryTeamsPageSize, 0).Return([]store.DirectoryTeam{}, 0, nil).Once()

		req, _ := http.NewRequest(http.MethodGet, "/teams", nil)
		rr := executeRequest(setUserContext(req, newTestUser()), directoryRouter(app))
		checkResponseCode(t, http.StatusOK, rr.Code)
		mockDir.AssertExpectations(t)
	})

	t.Run("403 for sponsors", func(t *testing.T) {
		app := newTestApplication(t)
		app.store.Directory.(*storemock.MockDirectoryStore).On("GetStatus", mock.Anything, "sponsor-1").Return(&store.DirectoryStatus{}, nil).Once()
		activeSponsor(app, 1)

		req, _ := http.NewRequest(http.MethodGet, "/teams", nil)
		rr := executeRequest(setUserContext(req, newSponsorUser()), directoryRouter(app))
		checkResponseCode(t, http.StatusForbidden, rr.Code)
	})

	t.Run("400 for a bad offset", func(t *testing.T) {
		app := newTestApplication(t)
		memberOf(app.store.Directory.(*storemock.MockDirectoryStore), "user-1")

		req, _ := http.NewRequest(http.MethodGet, "/teams?offset=-1", nil)
		rr := executeRequest(setUserContext(req, newTestUser()), directoryRouter(app))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	})
}
