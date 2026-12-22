package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/hackutd/harp/internal/mailer"
	"github.com/hackutd/harp/internal/store"
	"github.com/hackutd/harp/internal/store/storemock"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func TestGetWalkIns(t *testing.T) {
	t.Run("returns queue depth and pending list", func(t *testing.T) {
		app := newTestApplication(t)
		mockWalkIns := app.store.WalkIns.(*storemock.MockWalkInsStore)

		queue := []store.WalkIn{
			{ID: "wi-1", UserID: "user-1", Email: "a@test.com", Position: 1},
			{ID: "wi-2", UserID: "user-2", Email: "b@test.com", Position: 2},
			{ID: "wi-3", UserID: "user-3", Email: "c@test.com", Position: 3},
		}
		mockWalkIns.On("QueueDepth", mock.Anything).Return(3, 5, nil).Once()
		mockWalkIns.On("List", mock.Anything).Return(queue, nil).Once()

		req, err := http.NewRequest(http.MethodGet, "/", nil)
		require.NoError(t, err)
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.getWalkInsHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct {
			Data WalkInsResponse `json:"data"`
		}
		err = json.NewDecoder(rr.Body).Decode(&body)
		require.NoError(t, err)
		assert.Equal(t, 3, body.Data.Pending)
		assert.Equal(t, 5, body.Data.Total)
		assert.Len(t, body.Data.Queue, 3)
		assert.Equal(t, 1, body.Data.Queue[0].Position)

		mockWalkIns.AssertExpectations(t)
	})

	t.Run("empty queue returns zero counts", func(t *testing.T) {
		app := newTestApplication(t)
		mockWalkIns := app.store.WalkIns.(*storemock.MockWalkInsStore)

		mockWalkIns.On("QueueDepth", mock.Anything).Return(0, 0, nil).Once()
		mockWalkIns.On("List", mock.Anything).Return([]store.WalkIn{}, nil).Once()

		req, err := http.NewRequest(http.MethodGet, "/", nil)
		require.NoError(t, err)
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.getWalkInsHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct {
			Data WalkInsResponse `json:"data"`
		}
		err = json.NewDecoder(rr.Body).Decode(&body)
		require.NoError(t, err)
		assert.Equal(t, 0, body.Data.Pending)
		assert.Empty(t, body.Data.Queue)

		mockWalkIns.AssertExpectations(t)
	})

	t.Run("store error returns 500", func(t *testing.T) {
		app := newTestApplication(t)
		mockWalkIns := app.store.WalkIns.(*storemock.MockWalkInsStore)

		mockWalkIns.On("QueueDepth", mock.Anything).Return(0, 0, errors.New("db error")).Once()

		req, err := http.NewRequest(http.MethodGet, "/", nil)
		require.NoError(t, err)
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.getWalkInsHandler))
		checkResponseCode(t, http.StatusInternalServerError, rr.Code)

		mockWalkIns.AssertExpectations(t)
	})
}

func TestPromoteWalkIns(t *testing.T) {
	t.Run("promotes N users and fires acceptance emails", func(t *testing.T) {
		app := newTestApplication(t)
		mockWalkIns := app.store.WalkIns.(*storemock.MockWalkInsStore)
		mockMailer := app.mailer.(*mailer.MockClient)

		promoted := []store.User{
			{ID: "user-1", Email: "a@test.com"},
			{ID: "user-2", Email: "b@test.com"},
			{ID: "user-3", Email: "c@test.com"},
		}
		mockWalkIns.On("PromoteNext", mock.Anything, 3, "superadmin-1").Return(promoted, nil).Once()
		app.store.UserNotifications.(*storemock.MockUserNotificationsStore).On("Create", mock.Anything, mock.Anything).Return(nil).Times(len(promoted))
		mockMailer.On("SendWalkInAcceptedEmail", mock.AnythingOfType("string")).Return(nil).Maybe()

		body := `{"count":3}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.promoteWalkInsHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var resp struct {
			Data PromoteWalkInsResponse `json:"data"`
		}
		err = json.NewDecoder(rr.Body).Decode(&resp)
		require.NoError(t, err)
		assert.Equal(t, 3, resp.Data.PromotedCount)
		assert.Len(t, resp.Data.Promoted, 3)

		mockWalkIns.AssertExpectations(t)
	})

	t.Run("count=0 returns 400", func(t *testing.T) {
		app := newTestApplication(t)

		body := `{"count":0}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.promoteWalkInsHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	})

	t.Run("promotes only available when count exceeds pending", func(t *testing.T) {
		app := newTestApplication(t)
		mockWalkIns := app.store.WalkIns.(*storemock.MockWalkInsStore)
		mockMailer := app.mailer.(*mailer.MockClient)

		promoted := []store.User{
			{ID: "user-1", Email: "a@test.com"},
		}
		mockWalkIns.On("PromoteNext", mock.Anything, 5, "superadmin-1").Return(promoted, nil).Once()
		app.store.UserNotifications.(*storemock.MockUserNotificationsStore).On("Create", mock.Anything, mock.Anything).Return(nil).Times(len(promoted))
		mockMailer.On("SendWalkInAcceptedEmail", mock.AnythingOfType("string")).Return(nil).Maybe()

		body := `{"count":5}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.promoteWalkInsHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var resp struct {
			Data PromoteWalkInsResponse `json:"data"`
		}
		err = json.NewDecoder(rr.Body).Decode(&resp)
		require.NoError(t, err)
		assert.Equal(t, 1, resp.Data.PromotedCount)

		mockWalkIns.AssertExpectations(t)
	})

	t.Run("store error returns 500", func(t *testing.T) {
		app := newTestApplication(t)
		mockWalkIns := app.store.WalkIns.(*storemock.MockWalkInsStore)

		mockWalkIns.On("PromoteNext", mock.Anything, 3, "superadmin-1").Return(nil, errors.New("db error")).Once()

		body := `{"count":3}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.promoteWalkInsHandler))
		checkResponseCode(t, http.StatusInternalServerError, rr.Code)

		mockWalkIns.AssertExpectations(t)
	})
}

func TestAdmitHacker(t *testing.T) {
	scanTypes := []store.ScanType{
		{Name: "old_check_in", Category: store.ScanCategoryCheckIn, IsActive: false},
		{Name: "check_in", Category: store.ScanCategoryCheckIn, IsActive: true, Points: 10},
		{Name: "walk_in", Category: store.ScanCategoryWalkIn, IsActive: true},
	}
	checkInTypes := []string{"old_check_in", "check_in"}

	admit := func(t *testing.T, app *application, email string) *httptest.ResponseRecorder {
		t.Helper()
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(`{"email":"`+email+`"}`))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())
		return executeRequest(req, http.HandlerFunc(app.admitHackerHandler))
	}

	t.Run("accepts, confirms and checks in with the active check-in type", func(t *testing.T) {
		app := newTestApplication(t)
		mockUsers := app.store.Users.(*storemock.MockUsersStore)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		mockApps := app.store.Application.(*storemock.MockApplicationStore)
		mockScans := app.store.Scans.(*storemock.MockScansStore)

		hacker := newTestUser()
		admin := newSuperAdminUser()
		mockUsers.On("GetByEmail", mock.Anything, hacker.Email).Return(hacker, nil).Once()
		mockSettings.On("GetScanTypes", mock.Anything).Return(scanTypes, nil).Once()
		mockApps.On("Admit", mock.Anything, hacker.ID, admin.ID).Return(nil).Once()
		mockApps.On("GetByUserID", mock.Anything, hacker.ID).Return(&store.Application{ID: "app-1", UserID: hacker.ID}, nil).Once()
		mockScans.On("HasCheckIn", mock.Anything, hacker.ID, checkInTypes).Return(false, nil).Once()
		mockScans.On("Create", mock.Anything, mock.MatchedBy(func(s *store.Scan) bool {
			return s.UserID == hacker.ID && s.ScanType == "check_in" && s.Points == 10 && *s.ScannedBy == admin.ID
		})).Return(nil).Once()
		mockSettings.On("GetMealGroups", mock.Anything).Return([]string{}, nil).Once()

		rr := admit(t, app, hacker.Email)
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct {
			Data AdmitHackerResponse `json:"data"`
		}
		require.NoError(t, json.NewDecoder(rr.Body).Decode(&body))
		assert.Equal(t, hacker.ID, body.Data.UserID)
		assert.False(t, body.Data.AlreadyCheckedIn)

		mockUsers.AssertExpectations(t)
		mockSettings.AssertExpectations(t)
		mockApps.AssertExpectations(t)
		mockScans.AssertExpectations(t)
	})

	t.Run("someone already checked in gets no second scan", func(t *testing.T) {
		app := newTestApplication(t)
		mockUsers := app.store.Users.(*storemock.MockUsersStore)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		mockApps := app.store.Application.(*storemock.MockApplicationStore)
		mockScans := app.store.Scans.(*storemock.MockScansStore)

		hacker := newTestUser()
		mockUsers.On("GetByEmail", mock.Anything, hacker.Email).Return(hacker, nil).Once()
		mockSettings.On("GetScanTypes", mock.Anything).Return(scanTypes, nil).Once()
		mockApps.On("Admit", mock.Anything, hacker.ID, mock.Anything).Return(nil).Once()
		mockApps.On("GetByUserID", mock.Anything, hacker.ID).Return(&store.Application{ID: "app-1", UserID: hacker.ID}, nil).Once()
		mockScans.On("HasCheckIn", mock.Anything, hacker.ID, checkInTypes).Return(true, nil).Once()
		mockSettings.On("GetMealGroups", mock.Anything).Return([]string{}, nil).Once()

		rr := admit(t, app, hacker.Email)
		checkResponseCode(t, http.StatusOK, rr.Code)
		assert.Contains(t, rr.Body.String(), `"already_checked_in":true`)
		mockScans.AssertNotCalled(t, "Create", mock.Anything, mock.Anything)
	})

	t.Run("404 names the email when no account uses it", func(t *testing.T) {
		app := newTestApplication(t)
		mockUsers := app.store.Users.(*storemock.MockUsersStore)
		mockUsers.On("GetByEmail", mock.Anything, "nobody@test.com").Return(nil, store.ErrNotFound).Once()

		rr := admit(t, app, "nobody@test.com")
		checkResponseCode(t, http.StatusNotFound, rr.Code)
		assert.Contains(t, rr.Body.String(), "nobody@test.com")
	})

	t.Run("400 for an organizer, before anything changes", func(t *testing.T) {
		app := newTestApplication(t)
		mockUsers := app.store.Users.(*storemock.MockUsersStore)
		mockApps := app.store.Application.(*storemock.MockApplicationStore)
		organizer := newAdminUser()
		mockUsers.On("GetByEmail", mock.Anything, organizer.Email).Return(organizer, nil).Once()

		rr := admit(t, app, organizer.Email)
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
		assert.Contains(t, rr.Body.String(), "is an organizer")
		mockApps.AssertNotCalled(t, "Admit", mock.Anything, mock.Anything, mock.Anything)
	})

	t.Run("400 for a malformed email", func(t *testing.T) {
		app := newTestApplication(t)
		rr := admit(t, app, "not-an-email")
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	})
}
