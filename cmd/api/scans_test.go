package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/hackutd/harp/internal/mailer"
	"github.com/hackutd/harp/internal/store"
	"github.com/hackutd/harp/internal/store/storemock"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func TestGetScanTypes(t *testing.T) {
	app := newTestApplication(t)
	mockSettings := app.store.Settings.(*storemock.MockSettingsStore)

	t.Run("returns scan types", func(t *testing.T) {
		scanTypes := []store.ScanType{
			{Name: "check_in", DisplayName: "Check In", Category: store.ScanCategoryCheckIn, IsActive: true},
			{Name: "lunch", DisplayName: "Lunch", Category: store.ScanCategoryMeal, IsActive: true},
		}

		mockSettings.On("GetScanTypes", mock.Anything).Return(scanTypes, nil).Once()

		req, err := http.NewRequest(http.MethodGet, "/", nil)
		require.NoError(t, err)
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.getScanTypesHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct {
			Data ScanTypesResponse `json:"data"`
		}
		err = json.NewDecoder(rr.Body).Decode(&body)
		require.NoError(t, err)
		assert.Len(t, body.Data.ScanTypes, 2)
		assert.Equal(t, "check_in", body.Data.ScanTypes[0].Name)

		mockSettings.AssertExpectations(t)
	})
}

func TestCreateScan(t *testing.T) {
	scanTypes := []store.ScanType{
		{Name: "check_in", DisplayName: "Check In", Category: store.ScanCategoryCheckIn, IsActive: true, Points: 10},
		{Name: "lunch", DisplayName: "Lunch", Category: store.ScanCategoryMeal, IsActive: true, Points: 5},
		{Name: "inactive_item", DisplayName: "Inactive", Category: store.ScanCategorySwag, IsActive: false},
	}

	t.Run("check_in success", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		mockScans := app.store.Scans.(*storemock.MockScansStore)
		mockApps := app.store.Application.(*storemock.MockApplicationStore)

		groups := []string{"A", "B"}
		hackerApp := &store.Application{ID: "app-1", UserID: "user-1", MealGroup: nil}

		mockSettings.On("GetScanTypes", mock.Anything).Return(scanTypes, nil).Once()
		mockScans.On("HasCheckIn", mock.Anything, "user-1", []string{"check_in"}).Return(false, nil).Once()
		mockApps.On("GetCheckInEligibility", mock.Anything, "user-1").Return(&store.CheckInEligibility{Status: store.StatusAccepted, RSVPStatus: store.RSVPConfirmed}, nil).Once()
		mockSettings.On("GetMealGroups", mock.Anything).Return(groups, nil).Once()
		mockApps.On("GetByUserID", mock.Anything, "user-1").Return(hackerApp, nil).Once() // one read names them and holds their meal group
		mockApps.On("SetMealGroup", mock.Anything, "app-1", mock.AnythingOfType("string")).
			Return(&groups[0], nil).Once()
		mockScans.On("Create", mock.Anything, mock.MatchedBy(func(s *store.Scan) bool {
			return s.Points == 10
		})).Return(nil).Once()

		expectScannedPerson(app, "user-1")

		body := scanBody(app, "user-1", "check_in")
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScanHandler))
		checkResponseCode(t, http.StatusCreated, rr.Code)

		var resp struct {
			Data CreateScanResponse `json:"data"`
		}
		err = json.NewDecoder(rr.Body).Decode(&resp)
		require.NoError(t, err)
		assert.NotNil(t, resp.Data.MealGroup)
		assert.Contains(t, groups, *resp.Data.MealGroup)
		assert.Equal(t, 10, resp.Data.Points)

		mockSettings.AssertExpectations(t)
		mockScans.AssertExpectations(t)
		mockApps.AssertExpectations(t)
	})

	t.Run("item scan awards the scan type's configured points", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		mockScans := app.store.Scans.(*storemock.MockScansStore)
		mockApps := app.store.Application.(*storemock.MockApplicationStore)

		mockSettings.On("GetScanTypes", mock.Anything).Return(scanTypes, nil).Once()
		mockScans.On("HasCheckIn", mock.Anything, "user-1", []string{"check_in"}).Return(true, nil).Once()
		mockScans.On("Create", mock.Anything, mock.MatchedBy(func(s *store.Scan) bool {
			return s.Points == 5
		})).Return(nil).Once()

		expectScannedPerson(app, "user-1")

		body := scanBody(app, "user-1", "lunch")
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScanHandler))
		checkResponseCode(t, http.StatusCreated, rr.Code)

		var resp struct {
			Data CreateScanResponse `json:"data"`
		}
		err = json.NewDecoder(rr.Body).Decode(&resp)
		require.NoError(t, err)
		assert.Equal(t, 5, resp.Data.Points)

		mockSettings.AssertExpectations(t)
		mockScans.AssertExpectations(t)
		mockApps.AssertExpectations(t)
	})

	t.Run("check_in keeps existing meal group", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		mockScans := app.store.Scans.(*storemock.MockScansStore)
		mockApps := app.store.Application.(*storemock.MockApplicationStore)

		existing := "B"
		hackerApp := &store.Application{ID: "app-1", UserID: "user-1", MealGroup: &existing}

		mockSettings.On("GetScanTypes", mock.Anything).Return(scanTypes, nil).Once()
		mockScans.On("HasCheckIn", mock.Anything, "user-1", []string{"check_in"}).Return(false, nil).Once()
		mockApps.On("GetCheckInEligibility", mock.Anything, "user-1").Return(&store.CheckInEligibility{Status: store.StatusAccepted, RSVPStatus: store.RSVPConfirmed}, nil).Once()
		mockApps.On("GetByUserID", mock.Anything, "user-1").Return(hackerApp, nil).Once() // one read names them and holds their meal group
		mockScans.On("Create", mock.Anything, mock.AnythingOfType("*store.Scan")).Return(nil).Once()

		expectScannedPerson(app, "user-1")

		body := scanBody(app, "user-1", "check_in")
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScanHandler))
		checkResponseCode(t, http.StatusCreated, rr.Code)

		var resp struct {
			Data CreateScanResponse `json:"data"`
		}
		err = json.NewDecoder(rr.Body).Decode(&resp)
		require.NoError(t, err)
		require.NotNil(t, resp.Data.MealGroup)
		assert.Equal(t, existing, *resp.Data.MealGroup)

		// A hacker re-scanning at check-in must NOT be reassigned to a new group.
		mockApps.AssertNotCalled(t, "SetMealGroup", mock.Anything, mock.Anything, mock.Anything)
		mockSettings.AssertNotCalled(t, "GetMealGroups", mock.Anything)
		mockSettings.AssertExpectations(t)
		mockScans.AssertExpectations(t)
		mockApps.AssertExpectations(t)
	})

	t.Run("check_in success - meal group assignment failure is non-fatal", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		mockScans := app.store.Scans.(*storemock.MockScansStore)
		mockApps := app.store.Application.(*storemock.MockApplicationStore)

		mockSettings.On("GetScanTypes", mock.Anything).Return(scanTypes, nil).Once()
		mockScans.On("HasCheckIn", mock.Anything, "user-1", []string{"check_in"}).Return(false, nil).Once()
		mockApps.On("GetCheckInEligibility", mock.Anything, "user-1").Return(&store.CheckInEligibility{Status: store.StatusAccepted, RSVPStatus: store.RSVPConfirmed}, nil).Once()
		mockSettings.On("GetMealGroups", mock.Anything).Return(nil, errors.New("db error")).Once()
		mockScans.On("Create", mock.Anything, mock.AnythingOfType("*store.Scan")).Return(nil).Once()

		expectScannedPerson(app, "user-1")

		body := scanBody(app, "user-1", "check_in")
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScanHandler))
		checkResponseCode(t, http.StatusCreated, rr.Code)

		var resp struct {
			Data CreateScanResponse `json:"data"`
		}
		err = json.NewDecoder(rr.Body).Decode(&resp)
		require.NoError(t, err)
		assert.Nil(t, resp.Data.MealGroup)

		mockSettings.AssertExpectations(t)
		mockScans.AssertExpectations(t)
		mockApps.AssertExpectations(t)
	})

	t.Run("item scan when checked in", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		mockScans := app.store.Scans.(*storemock.MockScansStore)
		mockApps := app.store.Application.(*storemock.MockApplicationStore)

		mealGroup := "A"
		mockApps.On("GetByUserID", mock.Anything, "user-1").
			Return(&store.Application{UserID: "user-1", Status: store.StatusAccepted, MealGroup: &mealGroup}, nil).Once()

		mockSettings.On("GetScanTypes", mock.Anything).Return(scanTypes, nil).Once()
		mockScans.On("HasCheckIn", mock.Anything, "user-1", []string{"check_in"}).Return(true, nil).Once()
		mockScans.On("Create", mock.Anything, mock.AnythingOfType("*store.Scan")).Return(nil).Once()

		expectScannedPerson(app, "user-1")

		body := scanBody(app, "user-1", "lunch")
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScanHandler))
		checkResponseCode(t, http.StatusCreated, rr.Code)

		var resp struct {
			Data CreateScanResponse `json:"data"`
		}
		require.NoError(t, json.NewDecoder(rr.Body).Decode(&resp))
		require.NotNil(t, resp.Data.MealGroup)
		assert.Equal(t, mealGroup, *resp.Data.MealGroup)

		mockSettings.AssertExpectations(t)
		mockScans.AssertExpectations(t)
		mockApps.AssertExpectations(t)
	})

	t.Run("403 not checked in", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		mockScans := app.store.Scans.(*storemock.MockScansStore)

		mockSettings.On("GetScanTypes", mock.Anything).Return(scanTypes, nil).Once()
		mockScans.On("HasCheckIn", mock.Anything, "user-1", []string{"check_in"}).Return(false, nil).Once()
		expectScannedPerson(app, "user-1")

		body := scanBody(app, "user-1", "lunch")
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScanHandler))
		checkResponseCode(t, http.StatusForbidden, rr.Code)
		assert.Contains(t, rr.Body.String(), "Ada hasn't checked in yet")

		mockSettings.AssertExpectations(t)
		mockScans.AssertExpectations(t)
	})

	t.Run("item scan refused once a checked-in hacker is no longer accepted", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		mockScans := app.store.Scans.(*storemock.MockScansStore)

		mockSettings.On("GetScanTypes", mock.Anything).Return(scanTypes, nil).Once()
		mockScans.On("HasCheckIn", mock.Anything, "user-1", []string{"check_in"}).Return(true, nil).Once()
		// A super admin rejected them after they checked in.
		app.store.Application.(*storemock.MockApplicationStore).On("GetByUserID", mock.Anything, "user-1").
			Return(&store.Application{UserID: "user-1", Status: store.StatusRejected, Responses: json.RawMessage(`{"first_name":"Ada"}`)}, nil).Once()
		expectScannedPerson(app, "user-1")

		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(scanBody(app, "user-1", "lunch")))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScanHandler))
		checkResponseCode(t, http.StatusForbidden, rr.Code)
		assert.Contains(t, rr.Body.String(), "Ada is no longer accepted")
		mockScans.AssertNotCalled(t, "Create", mock.Anything, mock.Anything)
	})

	// Sponsors and organizers have codes for connecting; none of them is
	// scanned for anything.
	for _, tc := range []struct {
		role     store.UserRole
		scanType string
		want     string
	}{
		{store.RoleSponsor, "check_in", "is a sponsor, not a hacker"},
		{store.RoleSponsor, "walk_in", "is a sponsor, not a hacker"},
		{store.RoleSponsor, "lunch", "is a sponsor, not a hacker"},
		{store.RoleAdmin, "lunch", "is an organizer, not a hacker"},
		{store.RoleSuperAdmin, "walk_in", "is an organizer, not a hacker"},
	} {
		t.Run(fmt.Sprintf("403 %s scanned for %s", tc.role, tc.scanType), func(t *testing.T) {
			app := newTestApplication(t)
			mockScans := app.store.Scans.(*storemock.MockScansStore)
			mockWalkIns := app.store.WalkIns.(*storemock.MockWalkInsStore)

			app.store.Settings.(*storemock.MockSettingsStore).On("GetScanTypes", mock.Anything).
				Return(append(scanTypes, store.ScanType{Name: "walk_in", DisplayName: "Walk-In", Category: store.ScanCategoryWalkIn, IsActive: true}), nil).Once()
			app.store.Users.(*storemock.MockUsersStore).On("GetByID", mock.Anything, "user-1").
				Return(&store.User{ID: "user-1", Email: "priya@acme.com", Role: tc.role}, nil).Once()
			app.store.Application.(*storemock.MockApplicationStore).On("GetByUserID", mock.Anything, "user-1").
				Return(nil, store.ErrNotFound).Once()

			req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(scanBody(app, "user-1", tc.scanType)))
			require.NoError(t, err)
			req.Header.Set("Content-Type", "application/json")
			req = setUserContext(req, newAdminUser())

			rr := executeRequest(req, http.HandlerFunc(app.createScanHandler))
			checkResponseCode(t, http.StatusForbidden, rr.Code)
			assert.Contains(t, rr.Body.String(), "priya@acme.com "+tc.want)

			// Nothing is queued, created or charged for them.
			mockWalkIns.AssertNotCalled(t, "Enqueue", mock.Anything, mock.Anything)
			mockScans.AssertNotCalled(t, "Create", mock.Anything, mock.Anything)
			mockScans.AssertNotCalled(t, "HasCheckIn", mock.Anything, mock.Anything, mock.Anything)
		})
	}

	t.Run("409 duplicate", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		mockScans := app.store.Scans.(*storemock.MockScansStore)
		mockApp := app.store.Application.(*storemock.MockApplicationStore)

		expectScannedPerson(app, "user-1")
		mockSettings.On("GetScanTypes", mock.Anything).Return(scanTypes, nil).Once()
		mockScans.On("HasCheckIn", mock.Anything, "user-1", []string{"check_in"}).Return(false, nil).Once()
		mockApp.On("GetCheckInEligibility", mock.Anything, "user-1").Return(&store.CheckInEligibility{Status: store.StatusAccepted, RSVPStatus: store.RSVPConfirmed}, nil).Once()
		mockScans.On("Create", mock.Anything, mock.AnythingOfType("*store.Scan")).Return(store.ErrConflict).Once()

		body := scanBody(app, "user-1", "check_in")
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScanHandler))
		checkResponseCode(t, http.StatusConflict, rr.Code)

		mockSettings.AssertExpectations(t)
		mockScans.AssertExpectations(t)
		mockApp.AssertExpectations(t)
	})

	t.Run("400 invalid type", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)

		mockSettings.On("GetScanTypes", mock.Anything).Return(scanTypes, nil).Once()

		body := scanBody(app, "user-1", "nonexistent")
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScanHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)

		mockSettings.AssertExpectations(t)
	})

	t.Run("400 inactive type", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)

		mockSettings.On("GetScanTypes", mock.Anything).Return(scanTypes, nil).Once()

		body := scanBody(app, "user-1", "inactive_item")
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScanHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)

		mockSettings.AssertExpectations(t)
	})

	t.Run("400 bad body", func(t *testing.T) {
		app := newTestApplication(t)

		body := `{invalid`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScanHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	})

	shopScanTypes := []store.ScanType{
		{Name: "check_in", DisplayName: "Check In", Category: store.ScanCategoryCheckIn, IsActive: true, Points: 10},
		{Name: "hoodie", DisplayName: "Hoodie", Category: store.ScanCategoryShop, IsActive: true, Points: 50},
	}

	t.Run("shop scan deducts points and returns balance", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		mockScans := app.store.Scans.(*storemock.MockScansStore)
		mockApps := app.store.Application.(*storemock.MockApplicationStore)

		mockSettings.On("GetScanTypes", mock.Anything).Return(shopScanTypes, nil).Once()
		mockScans.On("HasCheckIn", mock.Anything, "user-1", []string{"check_in"}).Return(true, nil).Once()
		mockScans.On("CreatePurchase", mock.Anything, mock.MatchedBy(func(s *store.Scan) bool {
			return s.Points == -50
		})).Return(70, nil).Once()

		expectScannedPerson(app, "user-1")

		body := scanBody(app, "user-1", "hoodie")
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScanHandler))
		checkResponseCode(t, http.StatusCreated, rr.Code)

		var resp struct {
			Data CreateScanResponse `json:"data"`
		}
		err = json.NewDecoder(rr.Body).Decode(&resp)
		require.NoError(t, err)
		assert.Equal(t, -50, resp.Data.Points)
		require.NotNil(t, resp.Data.Balance)
		assert.Equal(t, 70, *resp.Data.Balance)

		// Shop scans go through CreatePurchase so the balance check is atomic.
		mockScans.AssertNotCalled(t, "Create", mock.Anything, mock.Anything)
		mockSettings.AssertExpectations(t)
		mockScans.AssertExpectations(t)
		mockApps.AssertExpectations(t)
	})

	t.Run("402 when insufficient points for shop scan", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		mockScans := app.store.Scans.(*storemock.MockScansStore)

		mockSettings.On("GetScanTypes", mock.Anything).Return(shopScanTypes, nil).Once()
		mockScans.On("HasCheckIn", mock.Anything, "user-1", []string{"check_in"}).Return(true, nil).Once()
		mockScans.On("CreatePurchase", mock.Anything, mock.AnythingOfType("*store.Scan")).
			Return(30, store.ErrInsufficientPoints).Once()
		mockSettings.On("GetPointsName", mock.Anything).Return("Hacker Coins", nil).Once()
		expectScannedPerson(app, "user-1")

		body := scanBody(app, "user-1", "hoodie")
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScanHandler))
		checkResponseCode(t, http.StatusPaymentRequired, rr.Code)

		var errBody struct {
			Error string `json:"error"`
		}
		err = json.NewDecoder(rr.Body).Decode(&errBody)
		require.NoError(t, err)
		assert.Equal(t, "Ada has 30 Hacker Coins: Hoodie costs 50", errBody.Error)

		mockSettings.AssertExpectations(t)
		mockScans.AssertExpectations(t)
	})

	t.Run("403 shop scan without check-in", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		mockScans := app.store.Scans.(*storemock.MockScansStore)

		mockSettings.On("GetScanTypes", mock.Anything).Return(shopScanTypes, nil).Once()
		mockScans.On("HasCheckIn", mock.Anything, "user-1", []string{"check_in"}).Return(false, nil).Once()
		expectScannedPerson(app, "user-1")

		body := scanBody(app, "user-1", "hoodie")
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScanHandler))
		checkResponseCode(t, http.StatusForbidden, rr.Code)

		mockScans.AssertNotCalled(t, "CreatePurchase", mock.Anything, mock.Anything)
		mockSettings.AssertExpectations(t)
		mockScans.AssertExpectations(t)
	})

	walkInScanTypes := []store.ScanType{
		{Name: "check_in", DisplayName: "Check In", Category: store.ScanCategoryCheckIn, IsActive: true},
		{Name: "walk_in", DisplayName: "Walk-In", Category: store.ScanCategoryWalkIn, IsActive: true},
		{Name: "lunch", DisplayName: "Lunch", Category: store.ScanCategoryMeal, IsActive: true},
	}

	t.Run("walk-in scan enqueues user and fires queued email", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		mockScans := app.store.Scans.(*storemock.MockScansStore)
		mockUsers := app.store.Users.(*storemock.MockUsersStore)
		mockWalkIns := app.store.WalkIns.(*storemock.MockWalkInsStore)
		mockMailer := app.mailer.(*mailer.MockClient)

		mockApps := app.store.Application.(*storemock.MockApplicationStore)

		mockSettings.On("GetScanTypes", mock.Anything).Return(walkInScanTypes, nil).Once()
		mockUsers.On("GetByID", mock.Anything, "user-1").Return(&store.User{ID: "user-1", Email: "hacker@test.com", Role: store.RoleHacker}, nil).Once()
		mockApps.On("GetByUserID", mock.Anything, "user-1").Return(nil, store.ErrNotFound).Once()
		mockApps.On("GetCheckInEligibility", mock.Anything, "user-1").Return(nil, store.ErrNotFound).Once()
		mockScans.On("HasCheckIn", mock.Anything, "user-1", []string{"check_in"}).Return(false, nil).Once()
		mockWalkIns.On("Position", mock.Anything, "user-1").Return(0, 0, nil).Once()
		mockWalkIns.On("Enqueue", mock.Anything, "user-1").Return(true, 7, nil).Once()
		mockMailer.On("SendWalkInQueuedEmail", "hacker@test.com", 7).Return(nil).Maybe()
		mockScans.On("Create", mock.Anything, mock.AnythingOfType("*store.Scan")).Return(nil).Once()

		body := scanBody(app, "user-1", "walk_in")
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScanHandler))
		checkResponseCode(t, http.StatusCreated, rr.Code)

		var resp struct {
			Data CreateScanResponse `json:"data"`
		}
		require.NoError(t, json.NewDecoder(rr.Body).Decode(&resp))
		require.NotNil(t, resp.Data.QueuePosition)
		assert.Equal(t, 7, *resp.Data.QueuePosition)

		mockSettings.AssertExpectations(t)
		mockScans.AssertExpectations(t)
		mockUsers.AssertExpectations(t)
		mockWalkIns.AssertExpectations(t)
	})

	// The walk-in queue is only for people who can't get in another way; each
	// refusal is a 409 that leaves the queue and their application alone.
	for _, tc := range []struct {
		name         string
		checkedIn    bool
		status       store.ApplicationStatus
		rsvp         store.RSVPStatus
		promoted     bool
		requiresRSVP bool
		queued       int
		want         string
	}{
		{name: "checked in", checkedIn: true, status: store.StatusAccepted, want: "Ada is already checked in"},
		{name: "accepted with a confirmed RSVP", status: store.StatusAccepted, rsvp: store.RSVPConfirmed, want: "Ada has a spot: scan them at check-in"},
		{name: "promoted from the queue", status: store.StatusAccepted, rsvp: store.RSVPWithdrawn, promoted: true, want: "Ada has a spot: scan them at check-in"},
		// With the RSVP requirement off, a pending RSVP checks in, so it isn't queued.
		{name: "accepted with a pending RSVP the door doesn't require", status: store.StatusAccepted, rsvp: store.RSVPPending, want: "Ada has a spot: scan them at check-in"},
		{name: "already queued", status: store.StatusWaitlisted, queued: 4, want: "Ada is already in the walk-in queue (#4)"},
	} {
		t.Run("409 walk-in scan of someone "+tc.name, func(t *testing.T) {
			app := newTestApplication(t)
			mockScans := app.store.Scans.(*storemock.MockScansStore)
			mockWalkIns := app.store.WalkIns.(*storemock.MockWalkInsStore)
			mockMailer := app.mailer.(*mailer.MockClient)
			mockApps := app.store.Application.(*storemock.MockApplicationStore)
			mockSettings := app.store.Settings.(*storemock.MockSettingsStore)

			mockSettings.On("GetScanTypes", mock.Anything).Return(walkInScanTypes, nil).Once()
			mockApps.On("GetByUserID", mock.Anything, "user-1").
				Return(&store.Application{UserID: "user-1", Status: tc.status, Responses: json.RawMessage(`{"first_name":"Ada"}`)}, nil).Once()
			mockApps.On("GetCheckInEligibility", mock.Anything, "user-1").
				Return(&store.CheckInEligibility{Status: tc.status, RSVPStatus: tc.rsvp, PromotedWalkIn: tc.promoted}, nil).Maybe()
			mockSettings.On("GetCheckInRequiresRSVP", mock.Anything).Return(tc.requiresRSVP, nil).Maybe()
			expectScannedPerson(app, "user-1")
			mockScans.On("HasCheckIn", mock.Anything, "user-1", []string{"check_in"}).Return(tc.checkedIn, nil).Once()
			mockWalkIns.On("Position", mock.Anything, "user-1").Return(tc.queued, 9, nil).Maybe()

			req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(scanBody(app, "user-1", "walk_in")))
			require.NoError(t, err)
			req.Header.Set("Content-Type", "application/json")
			req = setUserContext(req, newAdminUser())

			rr := executeRequest(req, http.HandlerFunc(app.createScanHandler))
			checkResponseCode(t, http.StatusConflict, rr.Code)
			assert.Contains(t, rr.Body.String(), tc.want)

			mockWalkIns.AssertNotCalled(t, "Enqueue", mock.Anything, mock.Anything)
			mockScans.AssertNotCalled(t, "Create", mock.Anything, mock.Anything)
			mockMailer.AssertNotCalled(t, "SendWalkInQueuedEmail", mock.Anything, mock.Anything)
		})
	}

	// An accepted hacker whose RSVP keeps them out of check-in waits in the
	// walk-in queue like anyone else, rather than being sent back to check-in.
	for _, rsvp := range []store.RSVPStatus{store.RSVPPending, store.RSVPDeclined, store.RSVPWithdrawn, store.RSVPForfeited} {
		t.Run("walk-in scan queues an accepted hacker with a "+string(rsvp)+" rsvp", func(t *testing.T) {
			app := newTestApplication(t)
			mockScans := app.store.Scans.(*storemock.MockScansStore)
			mockWalkIns := app.store.WalkIns.(*storemock.MockWalkInsStore)
			mockApps := app.store.Application.(*storemock.MockApplicationStore)
			mockSettings := app.store.Settings.(*storemock.MockSettingsStore)

			mockSettings.On("GetScanTypes", mock.Anything).Return(walkInScanTypes, nil).Once()
			mockApps.On("GetByUserID", mock.Anything, "user-1").
				Return(&store.Application{UserID: "user-1", Status: store.StatusAccepted, RSVPStatus: rsvp, Responses: json.RawMessage(`{"first_name":"Ada"}`)}, nil).Once()
			mockApps.On("GetCheckInEligibility", mock.Anything, "user-1").
				Return(&store.CheckInEligibility{Status: store.StatusAccepted, RSVPStatus: rsvp}, nil).Once()
			mockSettings.On("GetCheckInRequiresRSVP", mock.Anything).Return(true, nil).Maybe()
			expectScannedPerson(app, "user-1")
			mockScans.On("HasCheckIn", mock.Anything, "user-1", []string{"check_in"}).Return(false, nil).Once()
			mockWalkIns.On("Position", mock.Anything, "user-1").Return(0, 0, nil).Once()
			mockWalkIns.On("Enqueue", mock.Anything, "user-1").Return(true, 3, nil).Once()
			app.mailer.(*mailer.MockClient).On("SendWalkInQueuedEmail", mock.Anything, 3).Return(nil).Maybe()
			mockScans.On("Create", mock.Anything, mock.AnythingOfType("*store.Scan")).Return(nil).Once()

			req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(scanBody(app, "user-1", "walk_in")))
			require.NoError(t, err)
			req.Header.Set("Content-Type", "application/json")
			req = setUserContext(req, newAdminUser())

			rr := executeRequest(req, http.HandlerFunc(app.createScanHandler))
			checkResponseCode(t, http.StatusCreated, rr.Code)

			var resp struct {
				Data CreateScanResponse `json:"data"`
			}
			require.NoError(t, json.NewDecoder(rr.Body).Decode(&resp))
			require.NotNil(t, resp.Data.QueuePosition)
			assert.Equal(t, 3, *resp.Data.QueuePosition)

			mockApps.AssertExpectations(t)
			mockWalkIns.AssertExpectations(t)
			mockScans.AssertExpectations(t)
		})
	}

	// Being let in from the queue is a fresh claim on a spot, so the RSVP they
	// had before queueing no longer counts, even one they gave up.
	for _, rsvp := range []store.RSVPStatus{store.RSVPDeclined, store.RSVPWithdrawn, store.RSVPForfeited} {
		t.Run("check-in of a promoted walk-in with a "+string(rsvp)+" rsvp succeeds", func(t *testing.T) {
			app := newTestApplication(t)
			mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
			mockScans := app.store.Scans.(*storemock.MockScansStore)
			mockApp := app.store.Application.(*storemock.MockApplicationStore)

			mockSettings.On("GetScanTypes", mock.Anything).Return(walkInScanTypes, nil).Once()
			mockScans.On("HasCheckIn", mock.Anything, "user-1", []string{"check_in"}).Return(false, nil).Once()
			mockApp.On("GetCheckInEligibility", mock.Anything, "user-1").
				Return(&store.CheckInEligibility{Status: store.StatusAccepted, RSVPStatus: rsvp, PromotedWalkIn: true}, nil).Once()
			mockScans.On("Create", mock.Anything, mock.AnythingOfType("*store.Scan")).Return(nil).Once()
			mockSettings.On("GetMealGroups", mock.Anything).Return([]string{}, nil).Once()
			expectScannedPerson(app, "user-1")

			req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(scanBody(app, "user-1", "check_in")))
			require.NoError(t, err)
			req.Header.Set("Content-Type", "application/json")
			req = setUserContext(req, newAdminUser())

			rr := executeRequest(req, http.HandlerFunc(app.createScanHandler))
			checkResponseCode(t, http.StatusCreated, rr.Code)

			mockSettings.AssertNotCalled(t, "GetCheckInRequiresRSVP", mock.Anything)
			mockScans.AssertExpectations(t)
			mockApp.AssertExpectations(t)
		})
	}

	t.Run("check-in scan of waitlisted user returns 403 naming the status", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		mockScans := app.store.Scans.(*storemock.MockScansStore)
		mockApp := app.store.Application.(*storemock.MockApplicationStore)

		mockSettings.On("GetScanTypes", mock.Anything).Return(walkInScanTypes, nil).Once()
		mockScans.On("HasCheckIn", mock.Anything, "user-1", []string{"check_in"}).Return(false, nil).Once()
		mockApp.On("GetCheckInEligibility", mock.Anything, "user-1").
			Return(&store.CheckInEligibility{Status: store.StatusWaitlisted, RSVPStatus: store.RSVPPending}, nil).Once()
		app.store.WalkIns.(*storemock.MockWalkInsStore).On("Position", mock.Anything, "user-1").Return(0, 0, nil).Once()
		expectScannedPerson(app, "user-1")

		body := scanBody(app, "user-1", "check_in")
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScanHandler))
		checkResponseCode(t, http.StatusForbidden, rr.Code)
		// The volunteer needs the real reason, not a flat "forbidden".
		assert.Contains(t, rr.Body.String(), "Ada is waitlisted, not accepted")

		mockScans.AssertNotCalled(t, "Create", mock.Anything, mock.Anything)
		mockSettings.AssertExpectations(t)
		mockApp.AssertExpectations(t)
	})

	t.Run("check-in scan of a queued walk-in names their spot", func(t *testing.T) {
		app := newTestApplication(t)

		app.store.Settings.(*storemock.MockSettingsStore).On("GetScanTypes", mock.Anything).Return(walkInScanTypes, nil).Once()
		app.store.Scans.(*storemock.MockScansStore).On("HasCheckIn", mock.Anything, "user-1", []string{"check_in"}).Return(false, nil).Once()
		app.store.Application.(*storemock.MockApplicationStore).On("GetCheckInEligibility", mock.Anything, "user-1").
			Return(&store.CheckInEligibility{Status: store.StatusWaitlisted, RSVPStatus: store.RSVPPending}, nil).Once()
		app.store.WalkIns.(*storemock.MockWalkInsStore).On("Position", mock.Anything, "user-1").Return(12, 30, nil).Once()
		expectScannedPerson(app, "user-1")

		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(scanBody(app, "user-1", "check_in")))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScanHandler))
		checkResponseCode(t, http.StatusForbidden, rr.Code)
		assert.Contains(t, rr.Body.String(), "Ada is #12 in the walk-in queue and hasn't been let in yet")
	})

	// The RSVP gate: capacity and catering are planned off the RSVP-confirmed
	// count, so an accepted hacker who never claimed their spot is not let in.
	rsvpRejection := func(t *testing.T, rsvp store.RSVPStatus, wantMessage string) {
		t.Helper()

		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		mockScans := app.store.Scans.(*storemock.MockScansStore)
		mockApp := app.store.Application.(*storemock.MockApplicationStore)

		mockSettings.On("GetScanTypes", mock.Anything).Return(walkInScanTypes, nil).Once()
		mockScans.On("HasCheckIn", mock.Anything, "user-1", []string{"check_in"}).Return(false, nil).Once()
		mockApp.On("GetCheckInEligibility", mock.Anything, "user-1").
			Return(&store.CheckInEligibility{Status: store.StatusAccepted, RSVPStatus: rsvp}, nil).Once()
		mockSettings.On("GetCheckInRequiresRSVP", mock.Anything).Return(true, nil).Once()
		expectScannedPerson(app, "user-1")

		body := scanBody(app, "user-1", "check_in")
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScanHandler))
		checkResponseCode(t, http.StatusForbidden, rr.Code)
		assert.Contains(t, rr.Body.String(), wantMessage)

		// Nothing may be written: a rejected hacker must not consume a seat,
		// a meal group, or unlock downstream scans.
		mockScans.AssertNotCalled(t, "Create", mock.Anything, mock.Anything)
		mockApp.AssertNotCalled(t, "SetMealGroup", mock.Anything, mock.Anything, mock.Anything)
		mockSettings.AssertExpectations(t)
		mockScans.AssertExpectations(t)
		mockApp.AssertExpectations(t)
	}

	t.Run("check-in of accepted user with pending rsvp returns 403", func(t *testing.T) {
		rsvpRejection(t, store.RSVPPending, "Ada hasn't confirmed their RSVP")
	})

	t.Run("check-in of accepted user who declined rsvp returns 403", func(t *testing.T) {
		rsvpRejection(t, store.RSVPDeclined, "Ada declined their spot")
	})

	// A spot given up went to someone else, so the RSVP requirement toggle is
	// never consulted: the scan fails even with it off.
	for _, tc := range []struct {
		rsvp        store.RSVPStatus
		wantMessage string
	}{
		{store.RSVPWithdrawn, "Ada withdrew their RSVP"},
		{store.RSVPForfeited, "Ada's RSVP expired"},
	} {
		t.Run("check-in of accepted user with "+string(tc.rsvp)+" rsvp returns 403 regardless of the requirement", func(t *testing.T) {
			app := newTestApplication(t)
			mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
			mockScans := app.store.Scans.(*storemock.MockScansStore)
			mockApp := app.store.Application.(*storemock.MockApplicationStore)

			mockSettings.On("GetScanTypes", mock.Anything).Return(walkInScanTypes, nil).Once()
			mockScans.On("HasCheckIn", mock.Anything, "user-1", []string{"check_in"}).Return(false, nil).Once()
			mockApp.On("GetCheckInEligibility", mock.Anything, "user-1").
				Return(&store.CheckInEligibility{Status: store.StatusAccepted, RSVPStatus: tc.rsvp}, nil).Once()
			expectScannedPerson(app, "user-1")

			req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(scanBody(app, "user-1", "check_in")))
			require.NoError(t, err)
			req.Header.Set("Content-Type", "application/json")
			req = setUserContext(req, newAdminUser())

			rr := executeRequest(req, http.HandlerFunc(app.createScanHandler))
			checkResponseCode(t, http.StatusForbidden, rr.Code)
			assert.Contains(t, rr.Body.String(), tc.wantMessage)

			mockSettings.AssertNotCalled(t, "GetCheckInRequiresRSVP", mock.Anything)
			mockScans.AssertNotCalled(t, "Create", mock.Anything, mock.Anything)
			mockScans.AssertExpectations(t)
			mockApp.AssertExpectations(t)
		})
	}

	t.Run("check-in of promoted walk-in with pending rsvp succeeds", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		mockScans := app.store.Scans.(*storemock.MockScansStore)
		mockApp := app.store.Application.(*storemock.MockApplicationStore)

		groups := []string{"A", "B"}
		hackerApp := &store.Application{ID: "app-1", UserID: "user-1", MealGroup: nil}

		mockSettings.On("GetScanTypes", mock.Anything).Return(walkInScanTypes, nil).Once()
		mockScans.On("HasCheckIn", mock.Anything, "user-1", []string{"check_in"}).Return(false, nil).Once()
		// Promotion at the door is the walk-in's claim on a spot; they never
		// answer the RSVP form, so the gate must not consult it.
		mockApp.On("GetCheckInEligibility", mock.Anything, "user-1").Return(&store.CheckInEligibility{
			Status:         store.StatusAccepted,
			RSVPStatus:     store.RSVPPending,
			PromotedWalkIn: true,
		}, nil).Once()
		mockScans.On("Create", mock.Anything, mock.AnythingOfType("*store.Scan")).Return(nil).Once()
		mockSettings.On("GetMealGroups", mock.Anything).Return(groups, nil).Once()
		mockApp.On("GetByUserID", mock.Anything, "user-1").Return(hackerApp, nil).Once() // one read names them and holds their meal group
		mockApp.On("SetMealGroup", mock.Anything, "app-1", mock.AnythingOfType("string")).Return(&groups[0], nil).Once()

		expectScannedPerson(app, "user-1")

		body := scanBody(app, "user-1", "check_in")
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScanHandler))
		checkResponseCode(t, http.StatusCreated, rr.Code)

		var resp struct {
			Data CreateScanResponse `json:"data"`
		}
		require.NoError(t, json.NewDecoder(rr.Body).Decode(&resp))
		require.NotNil(t, resp.Data.MealGroup)

		mockSettings.AssertNotCalled(t, "GetCheckInRequiresRSVP", mock.Anything)
		mockSettings.AssertExpectations(t)
		mockScans.AssertExpectations(t)
		mockApp.AssertExpectations(t)
	})

	t.Run("check-in with pending rsvp succeeds when the requirement is off", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		mockScans := app.store.Scans.(*storemock.MockScansStore)
		mockApp := app.store.Application.(*storemock.MockApplicationStore)

		mockSettings.On("GetScanTypes", mock.Anything).Return(walkInScanTypes, nil).Once()
		mockScans.On("HasCheckIn", mock.Anything, "user-1", []string{"check_in"}).Return(false, nil).Once()
		mockApp.On("GetCheckInEligibility", mock.Anything, "user-1").
			Return(&store.CheckInEligibility{Status: store.StatusAccepted, RSVPStatus: store.RSVPPending}, nil).Once()
		// A hackathon that never runs the RSVP form leaves every application
		// pending, so the gate has to be switchable.
		mockSettings.On("GetCheckInRequiresRSVP", mock.Anything).Return(false, nil).Once()
		mockScans.On("Create", mock.Anything, mock.AnythingOfType("*store.Scan")).Return(nil).Once()
		mockSettings.On("GetMealGroups", mock.Anything).Return([]string{}, nil).Once()

		expectScannedPerson(app, "user-1")

		body := scanBody(app, "user-1", "check_in")
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScanHandler))
		checkResponseCode(t, http.StatusCreated, rr.Code)

		mockSettings.AssertExpectations(t)
		mockScans.AssertExpectations(t)
		mockApp.AssertExpectations(t)
	})

	t.Run("re-scan of a checked-in user is a 409 before the rsvp gate", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		mockScans := app.store.Scans.(*storemock.MockScansStore)
		mockApp := app.store.Application.(*storemock.MockApplicationStore)

		mockSettings.On("GetScanTypes", mock.Anything).Return(walkInScanTypes, nil).Once()
		mockScans.On("HasCheckIn", mock.Anything, "user-1", []string{"check_in"}).Return(true, nil).Once()
		expectScannedPerson(app, "user-1")

		body := scanBody(app, "user-1", "check_in")
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScanHandler))
		checkResponseCode(t, http.StatusConflict, rr.Code)
		assert.Contains(t, rr.Body.String(), "already checked in")

		// Someone already inside the building must not be turned away by a gate
		// that did not exist when they checked in.
		mockApp.AssertNotCalled(t, "GetCheckInEligibility", mock.Anything, mock.Anything)
		mockSettings.AssertExpectations(t)
		mockScans.AssertExpectations(t)
	})

	t.Run("meal scan is unaffected by rsvp status", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		mockScans := app.store.Scans.(*storemock.MockScansStore)
		mockApp := app.store.Application.(*storemock.MockApplicationStore)

		mockSettings.On("GetScanTypes", mock.Anything).Return(walkInScanTypes, nil).Once()
		mockScans.On("HasCheckIn", mock.Anything, "user-1", []string{"check_in"}).Return(true, nil).Once()
		mockScans.On("Create", mock.Anything, mock.AnythingOfType("*store.Scan")).Return(nil).Once()

		expectScannedPerson(app, "user-1")

		body := scanBody(app, "user-1", "lunch")
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScanHandler))
		checkResponseCode(t, http.StatusCreated, rr.Code)

		// The gate lives in the check-in branch only; item scans still key off
		// the check-in scan row.
		mockApp.AssertNotCalled(t, "GetCheckInEligibility", mock.Anything, mock.Anything)
		mockSettings.AssertNotCalled(t, "GetCheckInRequiresRSVP", mock.Anything)
		mockSettings.AssertExpectations(t)
		mockScans.AssertExpectations(t)
		mockApp.AssertExpectations(t)
	})

	t.Run("check-in scan of user with no application returns 403", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		mockScans := app.store.Scans.(*storemock.MockScansStore)
		mockApp := app.store.Application.(*storemock.MockApplicationStore)

		mockSettings.On("GetScanTypes", mock.Anything).Return(walkInScanTypes, nil).Once()
		mockScans.On("HasCheckIn", mock.Anything, "user-1", []string{"check_in"}).Return(false, nil).Once()
		mockApp.On("GetCheckInEligibility", mock.Anything, "user-1").Return(nil, store.ErrNotFound).Once()
		mockApp.On("GetByUserID", mock.Anything, "user-1").Return(nil, store.ErrNotFound).Once()
		expectScannedPerson(app, "user-1")

		body := scanBody(app, "user-1", "check_in")
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScanHandler))
		checkResponseCode(t, http.StatusForbidden, rr.Code)
		assert.Contains(t, rr.Body.String(), "hacker@test.com never applied: scan them as a walk-in")

		mockScans.AssertNotCalled(t, "Create", mock.Anything, mock.Anything)
		mockSettings.AssertExpectations(t)
		mockApp.AssertExpectations(t)
	})

	// Anyone can read a user ID off the directory, so a code HARP didn't sign
	// is refused before anything about the user is looked up.
	for name, key := range map[string]func(key []byte) string{
		"400 code without a signature":     func([]byte) string { return "" },
		"400 code signed for another user": func(key []byte) string { return signPersonCode(key, "user-2") },
		"400 code with an altered value":   func([]byte) string { return "AAAAAAAAAAAAAAAA" },
	} {
		t.Run(name, func(t *testing.T) {
			app := newTestApplication(t)
			mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
			mockScans := app.store.Scans.(*storemock.MockScansStore)

			body := fmt.Sprintf(`{"user_id":"user-1","key":%q,"scan_type":"check_in"}`, key(app.config.auth.scanCodeKey))
			req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
			require.NoError(t, err)
			req.Header.Set("Content-Type", "application/json")
			req = setUserContext(req, newAdminUser())

			rr := executeRequest(req, http.HandlerFunc(app.createScanHandler))
			checkResponseCode(t, http.StatusBadRequest, rr.Code)
			assert.Contains(t, rr.Body.String(), "QR code not recognized")

			mockSettings.AssertNotCalled(t, "GetScanTypes", mock.Anything)
			mockScans.AssertNotCalled(t, "HasCheckIn", mock.Anything, mock.Anything, mock.Anything)
			mockScans.AssertNotCalled(t, "Create", mock.Anything, mock.Anything)
		})
	}

	// A lunch scan of a checked-in hacker, to see who the response names.
	scanLunch := func(t *testing.T, app *application) CreateScanResponse {
		t.Helper()
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		mockScans := app.store.Scans.(*storemock.MockScansStore)

		mockSettings.On("GetScanTypes", mock.Anything).Return(scanTypes, nil).Once()
		mockScans.On("HasCheckIn", mock.Anything, "user-1", []string{"check_in"}).Return(true, nil).Once()
		mockScans.On("Create", mock.Anything, mock.Anything).Return(nil).Once()

		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(scanBody(app, "user-1", "lunch")))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScanHandler))
		checkResponseCode(t, http.StatusCreated, rr.Code)

		var resp struct {
			Data CreateScanResponse `json:"data"`
		}
		require.NoError(t, json.NewDecoder(rr.Body).Decode(&resp))
		return resp.Data
	}

	t.Run("names the scanned person with their photo", func(t *testing.T) {
		app := newTestApplication(t)
		picture := "https://lh3.googleusercontent.com/a/ada"
		app.store.Users.(*storemock.MockUsersStore).On("GetByID", mock.Anything, "user-1").
			Return(&store.User{ID: "user-1", Email: "ada@test.com", Role: store.RoleHacker, ProfilePictureURL: &picture}, nil).Once()
		app.store.Application.(*storemock.MockApplicationStore).On("GetByUserID", mock.Anything, "user-1").
			Return(&store.Application{UserID: "user-1", Status: store.StatusAccepted, Responses: json.RawMessage(`{"first_name":" Ada ","last_name":"Lovelace"}`)}, nil).Once()

		resp := scanLunch(t, app)
		require.NotNil(t, resp.Person)
		assert.Equal(t, "Ada Lovelace", resp.Person.Name)
		assert.Equal(t, &picture, resp.Person.PhotoURL)
	})

	t.Run("names someone who never applied by their email", func(t *testing.T) {
		app := newTestApplication(t)
		app.store.Users.(*storemock.MockUsersStore).On("GetByID", mock.Anything, "user-1").
			Return(&store.User{ID: "user-1", Email: "walkin@test.com", Role: store.RoleHacker}, nil).Once()
		app.store.Application.(*storemock.MockApplicationStore).On("GetByUserID", mock.Anything, "user-1").
			Return(nil, store.ErrNotFound).Once()

		resp := scanLunch(t, app)
		require.NotNil(t, resp.Person)
		assert.Equal(t, "walkin@test.com", resp.Person.Name)
		assert.Nil(t, resp.Person.PhotoURL)
	})

	t.Run("flags an application age under 18", func(t *testing.T) {
		for _, tc := range []struct {
			responses string
			want      bool
		}{
			{`{"first_name":"Ada","age":17}`, true},
			{`{"first_name":"Ada","age":18}`, false},
			{`{"first_name":"Ada"}`, false},
			{`{"first_name":"Ada","age":"17"}`, false}, // not a number reads as no age
		} {
			app := newTestApplication(t)
			app.store.Users.(*storemock.MockUsersStore).On("GetByID", mock.Anything, "user-1").
				Return(&store.User{ID: "user-1", Email: "ada@test.com", Role: store.RoleHacker}, nil).Once()
			app.store.Application.(*storemock.MockApplicationStore).On("GetByUserID", mock.Anything, "user-1").
				Return(&store.Application{UserID: "user-1", Status: store.StatusAccepted, Responses: json.RawMessage(tc.responses)}, nil).Once()

			resp := scanLunch(t, app)
			require.NotNil(t, resp.Person)
			assert.Equal(t, tc.want, resp.Person.Under18, tc.responses)
		}
		assert.False(t, under18(nil), "no application, no age")
	})

	t.Run("500 and nothing recorded when the person can't be loaded", func(t *testing.T) {
		app := newTestApplication(t)
		mockScans := app.store.Scans.(*storemock.MockScansStore)
		app.store.Settings.(*storemock.MockSettingsStore).On("GetScanTypes", mock.Anything).Return(scanTypes, nil).Once()
		app.store.Users.(*storemock.MockUsersStore).On("GetByID", mock.Anything, "user-1").
			Return(nil, errors.New("db down")).Once()

		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(scanBody(app, "user-1", "lunch")))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScanHandler))
		// Without the user there's no telling whether they're a hacker at all.
		checkResponseCode(t, http.StatusInternalServerError, rr.Code)
		mockScans.AssertNotCalled(t, "Create", mock.Anything, mock.Anything)
	})
}

// scanBody is a create-scan request carrying userID's signed code.
func scanBody(app *application, userID, scanType string) string {
	return fmt.Sprintf(`{"user_id":%q,"key":%q,"scan_type":%q}`,
		userID, signPersonCode(app.config.auth.scanCodeKey, userID), scanType)
}

// expectScannedPerson answers the lookups every scan makes of who it's for:
// an accepted hacker named Ada. Expectations a test sets first take priority.
func expectScannedPerson(app *application, userID string) {
	app.store.Users.(*storemock.MockUsersStore).On("GetByID", mock.Anything, userID).
		Return(&store.User{ID: userID, Email: "hacker@test.com", Role: store.RoleHacker}, nil).Maybe()
	app.store.Application.(*storemock.MockApplicationStore).On("GetByUserID", mock.Anything, userID).
		Return(&store.Application{UserID: userID, Status: store.StatusAccepted, Responses: json.RawMessage(`{"first_name":"Ada"}`)}, nil).Maybe()
}

func TestGetUserScans(t *testing.T) {
	t.Run("returns scans", func(t *testing.T) {
		app := newTestApplication(t)
		mockScans := app.store.Scans.(*storemock.MockScansStore)

		scannedBy := "admin-1"
		scans := []store.Scan{
			{ID: "scan-1", UserID: "user-1", ScanType: "check_in", ScannedBy: &scannedBy, ScannedAt: time.Now(), CreatedAt: time.Now()},
			{ID: "scan-2", UserID: "user-1", ScanType: "lunch", ScannedBy: &scannedBy, ScannedAt: time.Now(), CreatedAt: time.Now()},
		}

		mockScans.On("GetByUserID", mock.Anything, "user-1").Return(scans, nil).Once()

		r := chi.NewRouter()
		r.Get("/scans/user/{userID}", app.getUserScansHandler)
		req, err := http.NewRequest(http.MethodGet, "/scans/user/user-1", nil)
		require.NoError(t, err)
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, r)
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct {
			Data ScansResponse `json:"data"`
		}
		err = json.NewDecoder(rr.Body).Decode(&body)
		require.NoError(t, err)
		assert.Len(t, body.Data.Scans, 2)

		mockScans.AssertExpectations(t)
	})

	t.Run("empty list", func(t *testing.T) {
		app := newTestApplication(t)
		mockScans := app.store.Scans.(*storemock.MockScansStore)

		mockScans.On("GetByUserID", mock.Anything, "user-2").Return([]store.Scan{}, nil).Once()

		r := chi.NewRouter()
		r.Get("/scans/user/{userID}", app.getUserScansHandler)
		req, err := http.NewRequest(http.MethodGet, "/scans/user/user-2", nil)
		require.NoError(t, err)
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, r)
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct {
			Data ScansResponse `json:"data"`
		}
		err = json.NewDecoder(rr.Body).Decode(&body)
		require.NoError(t, err)
		assert.Empty(t, body.Data.Scans)

		mockScans.AssertExpectations(t)
	})

	t.Run("400 missing userID", func(t *testing.T) {
		app := newTestApplication(t)

		req, err := http.NewRequest(http.MethodGet, "/", nil)
		require.NoError(t, err)
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.getUserScansHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	})
}

func TestGetScanStats(t *testing.T) {
	t.Run("returns stats", func(t *testing.T) {
		app := newTestApplication(t)
		mockScans := app.store.Scans.(*storemock.MockScansStore)

		stats := []store.ScanStat{
			{ScanType: "check_in", Count: 50},
			{ScanType: "lunch", Count: 30},
		}

		mockScans.On("GetStats", mock.Anything).Return(stats, nil).Once()

		req, err := http.NewRequest(http.MethodGet, "/", nil)
		require.NoError(t, err)
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.getScanStatsHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct {
			Data ScanStatsResponse `json:"data"`
		}
		err = json.NewDecoder(rr.Body).Decode(&body)
		require.NoError(t, err)
		assert.Len(t, body.Data.Stats, 2)
		assert.Equal(t, 50, body.Data.Stats[0].Count)

		mockScans.AssertExpectations(t)
	})
}

func TestRebalanceScanStats(t *testing.T) {
	t.Run("admin recomputes stats", func(t *testing.T) {
		app := newTestApplication(t)
		mockScans := app.store.Scans.(*storemock.MockScansStore)

		stats := []store.ScanStat{
			{ScanType: "check_in", Count: 42},
			{ScanType: "lunch", Count: 17},
		}

		mockScans.On("RebalanceStats", mock.Anything).Return(stats, nil).Once()

		req, err := http.NewRequest(http.MethodPost, "/", nil)
		require.NoError(t, err)
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.rebalanceScanStatsHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct {
			Data ScanStatsResponse `json:"data"`
		}
		err = json.NewDecoder(rr.Body).Decode(&body)
		require.NoError(t, err)
		assert.Len(t, body.Data.Stats, 2)
		assert.Equal(t, "check_in", body.Data.Stats[0].ScanType)
		assert.Equal(t, 42, body.Data.Stats[0].Count)

		mockScans.AssertExpectations(t)
	})

	t.Run("500 on store error", func(t *testing.T) {
		app := newTestApplication(t)
		mockScans := app.store.Scans.(*storemock.MockScansStore)

		mockScans.On("RebalanceStats", mock.Anything).Return(nil, errors.New("db error")).Once()

		req, err := http.NewRequest(http.MethodPost, "/", nil)
		require.NoError(t, err)
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.rebalanceScanStatsHandler))
		checkResponseCode(t, http.StatusInternalServerError, rr.Code)

		mockScans.AssertExpectations(t)
	})

	t.Run("403 when hacker (non-admin)", func(t *testing.T) {
		app := newTestApplication(t)
		handler := app.RequireRoleMiddleware(store.RoleAdmin)(http.HandlerFunc(app.rebalanceScanStatsHandler))

		req, err := http.NewRequest(http.MethodPost, "/", nil)
		require.NoError(t, err)
		req = setUserContext(req, newTestUser())

		rr := executeRequest(req, handler)
		checkResponseCode(t, http.StatusForbidden, rr.Code)
	})

	t.Run("401 when unauthenticated", func(t *testing.T) {
		app := newTestApplication(t)
		handler := app.RequireRoleMiddleware(store.RoleAdmin)(http.HandlerFunc(app.rebalanceScanStatsHandler))

		req, err := http.NewRequest(http.MethodPost, "/", nil)
		require.NoError(t, err)

		rr := executeRequest(req, handler)
		checkResponseCode(t, http.StatusUnauthorized, rr.Code)
	})
}

func TestUpdateScanTypes(t *testing.T) {
	t.Run("success", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)

		types := []store.ScanType{
			{Name: "check_in", DisplayName: "Check In", Category: store.ScanCategoryCheckIn, IsActive: true},
			{Name: "walk_in", DisplayName: "Walk-In", Category: store.ScanCategoryWalkIn, IsActive: true},
			{Name: "lunch", DisplayName: "Lunch", Category: store.ScanCategoryMeal, IsActive: true},
		}

		mockSettings.On("UpdateScanTypes", mock.Anything, types).Return(nil).Once()

		body := `{"scan_types":[{"name":"check_in","display_name":"Check In","category":"check_in","is_active":true},{"name":"walk_in","display_name":"Walk-In","category":"walk_in","is_active":true},{"name":"lunch","display_name":"Lunch","category":"meal","is_active":true}]}`
		req, err := http.NewRequest(http.MethodPut, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.updateScanTypesHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		mockSettings.AssertExpectations(t)
	})

	t.Run("accepts scan types with points", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)

		types := []store.ScanType{
			{Name: "check_in", DisplayName: "Check In", Category: store.ScanCategoryCheckIn, IsActive: true, Points: 10},
			{Name: "walk_in", DisplayName: "Walk-In", Category: store.ScanCategoryWalkIn, IsActive: true},
		}

		mockSettings.On("UpdateScanTypes", mock.Anything, types).Return(nil).Once()

		body := `{"scan_types":[{"name":"check_in","display_name":"Check In","category":"check_in","is_active":true,"points":10},{"name":"walk_in","display_name":"Walk-In","category":"walk_in","is_active":true}]}`
		req, err := http.NewRequest(http.MethodPut, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.updateScanTypesHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		mockSettings.AssertExpectations(t)
	})

	t.Run("accepts shop category", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)

		types := []store.ScanType{
			{Name: "check_in", DisplayName: "Check In", Category: store.ScanCategoryCheckIn, IsActive: true},
			{Name: "walk_in", DisplayName: "Walk-In", Category: store.ScanCategoryWalkIn, IsActive: true},
			{Name: "hoodie", DisplayName: "Hoodie", Category: store.ScanCategoryShop, IsActive: true, Points: 50},
		}

		mockSettings.On("UpdateScanTypes", mock.Anything, types).Return(nil).Once()

		body := `{"scan_types":[{"name":"check_in","display_name":"Check In","category":"check_in","is_active":true},{"name":"walk_in","display_name":"Walk-In","category":"walk_in","is_active":true},{"name":"hoodie","display_name":"Hoodie","category":"shop","is_active":true,"points":50}]}`
		req, err := http.NewRequest(http.MethodPut, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.updateScanTypesHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		mockSettings.AssertExpectations(t)
	})

	t.Run("400 negative points", func(t *testing.T) {
		app := newTestApplication(t)

		body := `{"scan_types":[{"name":"check_in","display_name":"Check In","category":"check_in","is_active":true,"points":-5},{"name":"walk_in","display_name":"Walk-In","category":"walk_in","is_active":true}]}`
		req, err := http.NewRequest(http.MethodPut, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.updateScanTypesHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	})

	t.Run("400 duplicate names", func(t *testing.T) {
		app := newTestApplication(t)

		body := `{"scan_types":[{"name":"check_in","display_name":"Check In","category":"check_in","is_active":true},{"name":"check_in","display_name":"Check In 2","category":"check_in","is_active":true}]}`
		req, err := http.NewRequest(http.MethodPut, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.updateScanTypesHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)

		var errBody struct {
			Error string `json:"error"`
		}
		err = json.NewDecoder(rr.Body).Decode(&errBody)
		require.NoError(t, err)
		assert.Contains(t, errBody.Error, "duplicate scan type name")
	})

	t.Run("400 no check_in category", func(t *testing.T) {
		app := newTestApplication(t)

		body := `{"scan_types":[{"name":"walk_in","display_name":"Walk-In","category":"walk_in","is_active":true}]}`
		req, err := http.NewRequest(http.MethodPut, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.updateScanTypesHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)

		var errBody struct {
			Error string `json:"error"`
		}
		err = json.NewDecoder(rr.Body).Decode(&errBody)
		require.NoError(t, err)
		assert.Contains(t, errBody.Error, "check_in")
	})

	t.Run("400 no walk_in category", func(t *testing.T) {
		app := newTestApplication(t)

		body := `{"scan_types":[{"name":"check_in","display_name":"Check In","category":"check_in","is_active":true}]}`
		req, err := http.NewRequest(http.MethodPut, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.updateScanTypesHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)

		var errBody struct {
			Error string `json:"error"`
		}
		err = json.NewDecoder(rr.Body).Decode(&errBody)
		require.NoError(t, err)
		assert.Contains(t, errBody.Error, "walk_in")
	})

	t.Run("400 empty body", func(t *testing.T) {
		app := newTestApplication(t)

		body := `{}`
		req, err := http.NewRequest(http.MethodPut, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.updateScanTypesHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	})
}
