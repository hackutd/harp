package main

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/hackutd/harp/internal/store"
	"github.com/hackutd/harp/internal/store/storemock"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func overrideRequest(t *testing.T, app *application, method, body string, handler http.HandlerFunc) *httptest.ResponseRecorder {
	t.Helper()
	req, err := http.NewRequest(method, "/", bytes.NewBufferString(body))
	require.NoError(t, err)
	req = setUserContext(req, newSuperAdminUser())
	rctx := chi.NewRouteContext()
	rctx.URLParams.Add("applicationID", "app-1")
	req = req.WithContext(context.WithValue(req.Context(), chi.RouteCtxKey, rctx))
	return executeRequest(req, handler)
}

func TestSuperAdminCheckIn(t *testing.T) {
	scanTypes := []store.ScanType{
		{Name: "old_check_in", Category: store.ScanCategoryCheckIn, IsActive: false},
		{Name: "check_in", Category: store.ScanCategoryCheckIn, IsActive: true, Points: 5},
		{Name: "lunch", Category: store.ScanCategoryMeal, IsActive: true},
	}
	allCheckIns := []string{"old_check_in", "check_in"}

	t.Run("records a scan with the active check-in type", func(t *testing.T) {
		app := newTestApplication(t)
		apps := app.store.Application.(*storemock.MockApplicationStore)
		settings := app.store.Settings.(*storemock.MockSettingsStore)
		scans := app.store.Scans.(*storemock.MockScansStore)

		apps.On("GetByID", mock.Anything, "app-1").Return(newAcceptedApplication("user-1"), nil).Once()
		settings.On("GetScanTypes", mock.Anything).Return(scanTypes, nil).Once()
		settings.On("GetMealGroups", mock.Anything).Return([]string{}, nil).Once()
		scans.On("HasCheckIn", mock.Anything, "user-1", allCheckIns).Return(false, nil).Once()
		scans.On("Create", mock.Anything, mock.MatchedBy(func(s *store.Scan) bool {
			return s.UserID == "user-1" && s.ScanType == "check_in" && s.Points == 5
		})).Return(nil).Once()

		rr := overrideRequest(t, app, http.MethodPost, "", app.checkInApplicationHandler)
		checkResponseCode(t, http.StatusOK, rr.Code)
		scans.AssertExpectations(t)
	})

	t.Run("refuses a hacker checked in under any check-in type", func(t *testing.T) {
		app := newTestApplication(t)
		apps := app.store.Application.(*storemock.MockApplicationStore)
		settings := app.store.Settings.(*storemock.MockSettingsStore)
		scans := app.store.Scans.(*storemock.MockScansStore)

		apps.On("GetByID", mock.Anything, "app-1").Return(newAcceptedApplication("user-1"), nil).Once()
		settings.On("GetScanTypes", mock.Anything).Return(scanTypes, nil).Once()
		scans.On("HasCheckIn", mock.Anything, "user-1", allCheckIns).Return(true, nil).Once()

		rr := overrideRequest(t, app, http.MethodPost, "", app.checkInApplicationHandler)
		checkResponseCode(t, http.StatusConflict, rr.Code)
		scans.AssertNotCalled(t, "Create", mock.Anything, mock.Anything)
	})

	t.Run("undo removes every check-in type and 409s when there was none", func(t *testing.T) {
		app := newTestApplication(t)
		apps := app.store.Application.(*storemock.MockApplicationStore)
		settings := app.store.Settings.(*storemock.MockSettingsStore)
		scans := app.store.Scans.(*storemock.MockScansStore)

		apps.On("GetByID", mock.Anything, "app-1").Return(newAcceptedApplication("user-1"), nil).Twice()
		settings.On("GetScanTypes", mock.Anything).Return(scanTypes, nil).Twice()
		scans.On("DeleteCheckIns", mock.Anything, "user-1", allCheckIns).Return(int64(1), nil).Once()
		scans.On("DeleteCheckIns", mock.Anything, "user-1", allCheckIns).Return(int64(0), nil).Once()

		rr := overrideRequest(t, app, http.MethodDelete, "", app.undoCheckInHandler)
		checkResponseCode(t, http.StatusOK, rr.Code)
		rr = overrideRequest(t, app, http.MethodDelete, "", app.undoCheckInHandler)
		checkResponseCode(t, http.StatusConflict, rr.Code)
	})
}

func TestSuperAdminRSVPStatus(t *testing.T) {
	t.Run("sets a claimed spot", func(t *testing.T) {
		app := newTestApplication(t)
		apps := app.store.Application.(*storemock.MockApplicationStore)
		apps.On("SetRSVPStatus", mock.Anything, "app-1", store.RSVPConfirmed).Return(newAcceptedApplication("user-1"), nil).Once()

		rr := overrideRequest(t, app, http.MethodPatch, `{"rsvp_status":"confirmed"}`, app.setApplicationRSVPStatusHandler)
		checkResponseCode(t, http.StatusOK, rr.Code)
		apps.AssertExpectations(t)
	})

	t.Run("leaves pending to the reset", func(t *testing.T) {
		app := newTestApplication(t)
		rr := overrideRequest(t, app, http.MethodPatch, `{"rsvp_status":"pending"}`, app.setApplicationRSVPStatusHandler)
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	})
}

func TestSuperAdminReleaseDecision(t *testing.T) {
	app := newTestApplication(t)
	apps := app.store.Application.(*storemock.MockApplicationStore)
	apps.On("ReleaseDecision", mock.Anything, "app-1").Return(nil, store.ErrConflict).Once()

	rr := overrideRequest(t, app, http.MethodPost, "", app.releaseApplicationDecisionHandler)
	checkResponseCode(t, http.StatusConflict, rr.Code)
}
