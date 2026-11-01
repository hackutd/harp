package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"

	"github.com/hackutd/harp/internal/mailer"
	"github.com/hackutd/harp/internal/store"
	"github.com/hackutd/harp/internal/store/storemock"
)

const (
	piID   = "11111111-1111-1111-1111-111111111111"
	wireID = "22222222-2222-2222-2222-222222222222"
)

func hardwareRouter(app *application) chi.Router {
	r := chi.NewRouter()
	r.Get("/hardware", app.getHardwarePageHandler)
	r.Post("/hardware/requests", app.createHardwareRequestHandler)
	r.Post("/admin/hardware/requests/{requestID}/approve", app.approveHardwareRequestHandler)
	r.Post("/admin/hardware/requests/{requestID}/reject", app.rejectHardwareRequestHandler)
	r.Post("/admin/hardware/requests/{requestID}/checkout", app.checkoutHardwareRequestHandler)
	return r
}

func hardwareRequest(t *testing.T, user *store.User, method, path string, body any) *http.Request {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		require.NoError(t, json.NewEncoder(&buf).Encode(body))
	}
	req, err := http.NewRequest(method, path, &buf)
	require.NoError(t, err)
	return setUserContext(req, user)
}

func hardwareSchema() []store.ApplicationSchemaField {
	return []store.ApplicationSchemaField{
		{ID: "project_idea", Type: "textarea", Label: "What are you building?", Required: true},
	}
}

func TestHardwareLines(t *testing.T) {
	lines := hardwareLines([]HardwareLinePayload{
		{ItemID: piID, Quantity: 1},
		{ItemID: wireID, Quantity: 0},
		{ItemID: piID, Quantity: 2},
	})
	assert.Equal(t, []store.HardwareLineQuantity{{ItemID: piID, Quantity: 3}}, lines)
}

func TestIsPhotoRequestCoversHardware(t *testing.T) {
	req, _ := http.NewRequest(http.MethodGet, "/v1/hardware/items/"+piID+"/photo", nil)
	assert.True(t, isPhotoRequest(req))
}

func TestHardwareItemAvailable(t *testing.T) {
	item := store.HardwareItem{Quantity: 10, Held: 2, Out: 3, Given: 1, Missing: 1}
	assert.Equal(t, 3, item.Available())
	item.Quantity = 5
	assert.Equal(t, 0, item.Available(), "never below zero after the total is lowered")
}

func TestGetHardwarePage(t *testing.T) {
	t.Run("hacker without a confirmed RSVP is refused", func(t *testing.T) {
		app := newTestApplication(t)
		hw := app.store.Hardware.(*storemock.MockHardwareStore)
		hw.On("Eligibility", mock.Anything, "user-1").Return(store.HardwareEligibility{}, nil).Once()

		rr := executeRequest(hardwareRequest(t, newTestUser(), http.MethodGet, "/hardware", nil), hardwareRouter(app))
		checkResponseCode(t, http.StatusForbidden, rr.Code)
		assert.Contains(t, rr.Body.String(), "RSVP is confirmed")
		hw.AssertExpectations(t)
	})

	t.Run("sponsor is refused", func(t *testing.T) {
		app := newTestApplication(t)
		hw := app.store.Hardware.(*storemock.MockHardwareStore)
		hw.On("Eligibility", mock.Anything, "user-1").Return(store.HardwareEligibility{Member: true}, nil).Once()
		sponsor := newTestUser()
		sponsor.Role = store.RoleSponsor

		rr := executeRequest(hardwareRequest(t, sponsor, http.MethodGet, "/hardware", nil), hardwareRouter(app))
		checkResponseCode(t, http.StatusForbidden, rr.Code)
	})

	t.Run("RSVPed hacker sees stock, the form and their standing", func(t *testing.T) {
		app := newTestApplication(t)
		hw := app.store.Hardware.(*storemock.MockHardwareStore)
		settings := app.store.Settings.(*storemock.MockSettingsStore)
		hw.On("Eligibility", mock.Anything, "user-1").Return(store.HardwareEligibility{Member: true}, nil).Once()
		hw.On("ListItems", mock.Anything, false).Return([]store.HardwareItem{
			{ID: piID, Name: "Raspberry Pi 5", Quantity: 5, Held: 1, Out: 2},
		}, nil).Once()
		hw.On("ListForUser", mock.Anything, "user-1").Return([]store.HardwareRequest{}, nil).Once()
		settings.On("GetHardwareRequestSchema", mock.Anything).Return(hardwareSchema(), nil).Once()
		settings.On("GetHardwareRequestsEnabled", mock.Anything).Return(true, nil).Once()

		rr := executeRequest(hardwareRequest(t, newTestUser(), http.MethodGet, "/hardware", nil), hardwareRouter(app))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct {
			Data HardwarePageResponse `json:"data"`
		}
		require.NoError(t, json.Unmarshal(rr.Body.Bytes(), &body))
		require.Len(t, body.Data.Items, 1)
		assert.Equal(t, 2, body.Data.Items[0].Available)
		assert.True(t, body.Data.RequestsOpen)
		assert.False(t, body.Data.CheckedIn)
		assert.Len(t, body.Data.Schema, 1)
		hw.AssertExpectations(t)
	})
}

func TestCreateHardwareRequest(t *testing.T) {
	answers := json.RawMessage(`{"project_idea":"A plant-watering robot"}`)
	payload := func(emails ...string) CreateHardwareRequestPayload {
		return CreateHardwareRequestPayload{
			Items:      []HardwareLinePayload{{ItemID: piID, Quantity: 1}, {ItemID: piID, Quantity: 1}},
			TeamEmails: emails,
			Responses:  answers,
		}
	}
	// ready sets up a checked-in hacker with requests open.
	ready := func(t *testing.T) (*application, *storemock.MockHardwareStore, *storemock.MockSettingsStore) {
		app := newTestApplication(t)
		hw := app.store.Hardware.(*storemock.MockHardwareStore)
		settings := app.store.Settings.(*storemock.MockSettingsStore)
		hw.On("Eligibility", mock.Anything, "user-1").Return(store.HardwareEligibility{Member: true, CheckedIn: true}, nil).Once()
		settings.On("GetHardwareRequestsEnabled", mock.Anything).Return(true, nil).Once()
		hw.On("CountOpenForUser", mock.Anything, "user-1").Return(0, nil).Once()
		return app, hw, settings
	}
	post := func(app *application, body any) int {
		req := hardwareRequest(t, newTestUser(), http.MethodPost, "/hardware/requests", body)
		return executeRequest(req, hardwareRouter(app)).Code
	}

	t.Run("refused while requests are closed", func(t *testing.T) {
		app := newTestApplication(t)
		hw := app.store.Hardware.(*storemock.MockHardwareStore)
		settings := app.store.Settings.(*storemock.MockSettingsStore)
		hw.On("Eligibility", mock.Anything, "user-1").Return(store.HardwareEligibility{Member: true, CheckedIn: true}, nil).Once()
		settings.On("GetHardwareRequestsEnabled", mock.Anything).Return(false, nil).Once()

		req := hardwareRequest(t, newTestUser(), http.MethodPost, "/hardware/requests", payload())
		rr := executeRequest(req, hardwareRouter(app))
		checkResponseCode(t, http.StatusForbidden, rr.Code)
		assert.Contains(t, rr.Body.String(), "aren't open right now")
		hw.AssertNotCalled(t, "CreateRequest", mock.Anything, mock.Anything, mock.Anything, mock.Anything, mock.Anything)
	})

	t.Run("one over the open-request cap is a conflict", func(t *testing.T) {
		app := newTestApplication(t)
		hw := app.store.Hardware.(*storemock.MockHardwareStore)
		settings := app.store.Settings.(*storemock.MockSettingsStore)
		hw.On("Eligibility", mock.Anything, "user-1").Return(store.HardwareEligibility{Member: true, CheckedIn: true}, nil).Once()
		settings.On("GetHardwareRequestsEnabled", mock.Anything).Return(true, nil).Once()
		hw.On("CountOpenForUser", mock.Anything, "user-1").Return(hardwareMaxOpenRequests, nil).Once()

		req := hardwareRequest(t, newTestUser(), http.MethodPost, "/hardware/requests", payload())
		rr := executeRequest(req, hardwareRouter(app))
		checkResponseCode(t, http.StatusConflict, rr.Code)
		assert.Contains(t, rr.Body.String(), "cancel one or wait")
		hw.AssertNotCalled(t, "CreateRequest", mock.Anything, mock.Anything, mock.Anything, mock.Anything, mock.Anything)
	})

	t.Run("refused before check-in", func(t *testing.T) {
		app := newTestApplication(t)
		hw := app.store.Hardware.(*storemock.MockHardwareStore)
		settings := app.store.Settings.(*storemock.MockSettingsStore)
		hw.On("Eligibility", mock.Anything, "user-1").Return(store.HardwareEligibility{Member: true}, nil).Once()
		settings.On("GetHardwareRequestsEnabled", mock.Anything).Return(true, nil).Once()

		req := hardwareRequest(t, newTestUser(), http.MethodPost, "/hardware/requests", payload())
		rr := executeRequest(req, hardwareRouter(app))
		checkResponseCode(t, http.StatusForbidden, rr.Code)
		assert.Contains(t, rr.Body.String(), "check in at the event")
	})

	t.Run("a teammate without an account is named", func(t *testing.T) {
		app, hw, _ := ready(t)
		hw.On("ResolveTeam", mock.Anything, []string{"ghost@test.com"}).Return([]store.HardwareTeamMember{}, nil).Once()

		req := hardwareRequest(t, newTestUser(), http.MethodPost, "/hardware/requests", payload("Ghost@test.com"))
		rr := executeRequest(req, hardwareRouter(app))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
		assert.Contains(t, rr.Body.String(), "ghost@test.com")
	})

	t.Run("a teammate without a confirmed RSVP is refused", func(t *testing.T) {
		app, hw, _ := ready(t)
		hw.On("ResolveTeam", mock.Anything, []string{"late@test.com"}).Return([]store.HardwareTeamMember{
			{UserID: "user-2", Email: "late@test.com", Role: store.RoleHacker, Member: false},
		}, nil).Once()

		checkResponseCode(t, http.StatusBadRequest, post(app, payload("late@test.com")))
	})

	t.Run("a team over four is refused", func(t *testing.T) {
		app, _, _ := ready(t)
		checkResponseCode(t, http.StatusBadRequest, post(app, payload("a@test.com", "b@test.com", "c@test.com", "d@test.com")))
	})

	t.Run("required answers are enforced", func(t *testing.T) {
		app, _, settings := ready(t)
		settings.On("GetHardwareRequestSchema", mock.Anything).Return(hardwareSchema(), nil).Once()
		body := payload()
		body.Responses = json.RawMessage(`{}`)

		checkResponseCode(t, http.StatusBadRequest, post(app, body))
	})

	t.Run("files the request for the whole team", func(t *testing.T) {
		app, hw, settings := ready(t)
		settings.On("GetHardwareRequestSchema", mock.Anything).Return(hardwareSchema(), nil).Once()
		hw.On("ResolveTeam", mock.Anything, []string{"mate@test.com"}).Return([]store.HardwareTeamMember{
			{UserID: "user-2", Email: "mate@test.com", Role: store.RoleHacker, Member: true},
		}, nil).Once()
		hw.On("CreateRequest", mock.Anything, "user-1", []string{"user-1", "user-2"},
			[]store.HardwareLineQuantity{{ItemID: piID, Quantity: 2}}, mock.Anything).
			Return(&store.HardwareRequest{ID: "req-1", Status: store.HardwareRequestPending}, nil).Once()

		// The caller's own email in the list is ignored, not counted twice.
		checkResponseCode(t, http.StatusCreated, post(app, payload("mate@test.com", "HACKER@test.com")))
		hw.AssertExpectations(t)
	})
}

func TestApproveHardwareRequest(t *testing.T) {
	body := ApproveHardwareRequestPayload{
		Items:            []HardwareLinePayload{{ItemID: piID, Quantity: 1}},
		UTCOffsetMinutes: -300,
	}
	approve := func(app *application) *http.Request {
		return hardwareRequest(t, newAdminUser(), http.MethodPost, "/admin/hardware/requests/req-1/approve", body)
	}

	t.Run("not enough stock is a conflict naming the item", func(t *testing.T) {
		app := newTestApplication(t)
		hw := app.store.Hardware.(*storemock.MockHardwareStore)
		hw.On("Approve", mock.Anything, "req-1", "admin-1", []store.HardwareLineQuantity{{ItemID: piID, Quantity: 1}}, "").
			Return(nil, false, &store.HardwareStockError{Item: "Raspberry Pi 5", Available: 0}).Once()

		rr := executeRequest(approve(app), hardwareRouter(app))
		checkResponseCode(t, http.StatusConflict, rr.Code)
		assert.Contains(t, rr.Body.String(), "only 0 Raspberry Pi 5 left")
	})

	t.Run("tells every teammate in the feed and by email, in local time", func(t *testing.T) {
		app := newTestApplication(t)
		hw := app.store.Hardware.(*storemock.MockHardwareStore)
		notifs := app.store.UserNotifications.(*storemock.MockUserNotificationsStore)
		mail := app.mailer.(*mailer.MockClient)

		pickup := time.Date(2026, 11, 7, 20, 42, 0, 0, time.UTC) // 3:42 PM CDT
		ada := "Ada"
		approved := &store.HardwareRequest{
			ID: "req-1", Status: store.HardwareRequestApproved, PickupBy: &pickup,
			Members: []store.HardwareRequestMember{
				{UserID: "user-1", Email: "ada@test.com", FirstName: &ada},
				{UserID: "user-2", Email: "bo@test.com"},
			},
			Lines: []store.HardwareRequestLine{
				{ItemID: piID, Name: "Raspberry Pi 5", Requested: 2, Approved: 1},
				{ItemID: wireID, Name: "Jumper wires", Requested: 1, Approved: 0},
			},
		}
		hw.On("Approve", mock.Anything, "req-1", "admin-1", mock.Anything, "").Return(approved, false, nil).Once()
		notifs.On("Create", mock.Anything, mock.MatchedBy(func(n *store.UserNotification) bool {
			return strings.Contains(n.Body, "3:42 PM") && *n.URL == hardwareRequestURL("req-1")
		})).Return(nil).Twice()
		wantData := mock.MatchedBy(func(d mailer.TemplateData) bool {
			return d.PickupBy == "3:42 PM" && len(d.Hardware) == 1 && d.Hardware[0].Name == "Raspberry Pi 5"
		})
		mail.On("SendHardwareDecisionEmail", "ada@test.com", "Ada", true, wantData).Return(nil).Once()
		mail.On("SendHardwareDecisionEmail", "bo@test.com", "", true, wantData).Return(nil).Once()

		rr := executeRequest(approve(app), hardwareRouter(app))
		app.backgroundJobs.Wait()
		checkResponseCode(t, http.StatusOK, rr.Code)
		notifs.AssertExpectations(t)
		mail.AssertExpectations(t)
	})

	t.Run("changing a live hold notifies the team without another email", func(t *testing.T) {
		app := newTestApplication(t)
		hw := app.store.Hardware.(*storemock.MockHardwareStore)
		notifs := app.store.UserNotifications.(*storemock.MockUserNotificationsStore)
		mail := app.mailer.(*mailer.MockClient)

		pickup := time.Date(2026, 11, 7, 20, 42, 0, 0, time.UTC)
		changed := &store.HardwareRequest{
			ID: "req-1", Status: store.HardwareRequestApproved, PickupBy: &pickup,
			Members: []store.HardwareRequestMember{{UserID: "user-1", Email: "ada@test.com"}},
		}
		hw.On("Approve", mock.Anything, "req-1", "admin-1", mock.Anything, "").Return(changed, true, nil).Once()
		notifs.On("Create", mock.Anything, mock.MatchedBy(func(n *store.UserNotification) bool {
			return n.Title == "Your hardware hold changed" && strings.Contains(n.Body, "3:42 PM")
		})).Return(nil).Once()

		rr := executeRequest(approve(app), hardwareRouter(app))
		app.backgroundJobs.Wait()
		checkResponseCode(t, http.StatusOK, rr.Code)
		notifs.AssertExpectations(t)
		mail.AssertNotCalled(t, "SendHardwareDecisionEmail", mock.Anything, mock.Anything, mock.Anything, mock.Anything)
	})
}

func TestSweepLapsedHardwareHolds(t *testing.T) {
	app := newTestApplication(t)
	hw := app.store.Hardware.(*storemock.MockHardwareStore)
	notifs := app.store.UserNotifications.(*storemock.MockUserNotificationsStore)
	hw.On("ClaimLapsedHolds", mock.Anything).Return([]store.HardwareRequest{{
		ID: "req-1", Status: store.HardwareRequestApproved, Expired: true,
		Members: []store.HardwareRequestMember{{UserID: "user-1"}, {UserID: "user-2"}},
	}}, nil).Once()
	notifs.On("Create", mock.Anything, mock.MatchedBy(func(n *store.UserNotification) bool {
		return n.Title == "Your hardware hold lapsed" && *n.URL == hardwareRequestURL("req-1")
	})).Return(nil).Twice()

	app.sweepLapsedHardwareHolds(t.Context())
	notifs.AssertExpectations(t)
}

func TestRejectHardwareRequestEmailsTheTeam(t *testing.T) {
	app := newTestApplication(t)
	hw := app.store.Hardware.(*storemock.MockHardwareStore)
	notifs := app.store.UserNotifications.(*storemock.MockUserNotificationsStore)
	mail := app.mailer.(*mailer.MockClient)
	rejected := &store.HardwareRequest{ID: "req-1", Status: store.HardwareRequestRejected, DecisionNote: "Out of Pis",
		Members: []store.HardwareRequestMember{{UserID: "user-1", Email: "ada@test.com"}}}
	hw.On("Reject", mock.Anything, "req-1", "admin-1", "Out of Pis").Return(rejected, nil).Once()
	notifs.On("Create", mock.Anything, mock.MatchedBy(func(n *store.UserNotification) bool {
		return n.Body == "Out of Pis"
	})).Return(nil).Once()
	mail.On("SendHardwareDecisionEmail", "ada@test.com", "", false, mock.Anything).Return(nil).Once()

	req := hardwareRequest(t, newAdminUser(), http.MethodPost, "/admin/hardware/requests/req-1/reject",
		RejectHardwareRequestPayload{Note: " Out of Pis "})
	rr := executeRequest(req, hardwareRouter(app))
	app.backgroundJobs.Wait()
	checkResponseCode(t, http.StatusOK, rr.Code)
	mail.AssertExpectations(t)
}

func TestCheckoutHardwareRequest(t *testing.T) {
	body := CheckoutHardwareRequestPayload{
		Items:         []HardwareLinePayload{{ItemID: piID, Quantity: 1}},
		LicenseUserID: "33333333-3333-3333-3333-333333333333",
		LicenseSlot:   "B4",
	}
	checkout := func(app *application, body CheckoutHardwareRequestPayload) int {
		req := hardwareRequest(t, newAdminUser(), http.MethodPost, "/admin/hardware/requests/req-1/checkout", body)
		return executeRequest(req, hardwareRouter(app)).Code
	}

	t.Run("refused without the driver's license", func(t *testing.T) {
		app := newTestApplication(t)
		hw := app.store.Hardware.(*storemock.MockHardwareStore)

		checkResponseCode(t, http.StatusBadRequest, checkout(app, body))
		hw.AssertNotCalled(t, "Checkout", mock.Anything, mock.Anything, mock.Anything, mock.Anything)
	})

	t.Run("records the license and what left the desk", func(t *testing.T) {
		app := newTestApplication(t)
		hw := app.store.Hardware.(*storemock.MockHardwareStore)
		hw.On("Checkout", mock.Anything, "req-1", "admin-1", store.HardwareCheckout{
			Lines:         []store.HardwareLineQuantity{{ItemID: piID, Quantity: 1}},
			LicenseUserID: body.LicenseUserID,
			LicenseSlot:   "B4",
		}).Return(&store.HardwareRequest{ID: "req-1", Status: store.HardwareRequestCheckedOut}, nil).Once()

		withLicense := body
		withLicense.LicenseCollected = true
		checkResponseCode(t, http.StatusOK, checkout(app, withLicense))
		hw.AssertExpectations(t)
	})
}
