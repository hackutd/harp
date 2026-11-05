package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/hackutd/harp/internal/store"
	"github.com/hackutd/harp/internal/store/storemock"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

const (
	testSponsorID       = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
	testSponsorAccessID = "ffffffff-bbbb-cccc-dddd-eeeeeeeeeeee"
)

func jsonRequest(t *testing.T, method string, body any) *http.Request {
	t.Helper()
	data, err := json.Marshal(body)
	require.NoError(t, err)
	req, err := http.NewRequest(method, "/", bytes.NewReader(data))
	require.NoError(t, err)
	req.Header.Set("Content-Type", "application/json")
	return setUserContext(req, newSuperAdminUser())
}

func withAccessParam(req *http.Request, id string) *http.Request {
	rctx := chi.NewRouteContext()
	rctx.URLParams.Add("accessID", id)
	return req.WithContext(context.WithValue(req.Context(), chi.RouteCtxKey, rctx))
}

// noExistingUsers is the usual case: nobody has signed up with the granted
// email or domain yet.
func noExistingUsers(app *application) *storemock.MockUsersStore {
	mockUsers := app.store.Users.(*storemock.MockUsersStore)
	mockUsers.On("ListByEmailOrDomain", mock.Anything, mock.Anything, mock.Anything, existingUsersLimit).
		Return(&store.UserSearchResult{Users: []store.UserListItem{}}, nil).Maybe()
	return mockUsers
}

func decodeSponsorAccessResponse(t *testing.T, rr *httptest.ResponseRecorder) SponsorAccessResponse {
	t.Helper()
	var body struct {
		Data SponsorAccessResponse `json:"data"`
	}
	require.NoError(t, json.NewDecoder(rr.Body).Decode(&body))
	return body.Data
}

func TestCreateSponsorAccess(t *testing.T) {
	future := time.Now().Add(30 * 24 * time.Hour)

	t.Run("grants a domain, normalized", func(t *testing.T) {
		app := newTestApplication(t)
		mockAccess := app.store.SponsorAccess.(*storemock.MockSponsorAccessStore)
		mockAccess.On("Create", mock.Anything, mock.MatchedBy(func(a *store.SponsorAccess) bool {
			return a.Domain != nil && *a.Domain == "acme.com" && a.Email == nil && a.SponsorID == testSponsorID && a.OnsiteInterviews
		})).Return(nil).Once()
		mockUsers := app.store.Users.(*storemock.MockUsersStore)
		mockUsers.On("ListByEmailOrDomain", mock.Anything, "", "acme.com", existingUsersLimit).
			Return(&store.UserSearchResult{Users: []store.UserListItem{}}, nil).Once()

		req := jsonRequest(t, http.MethodPost, map[string]any{
			"sponsor_id": testSponsorID, "domain": " @ACME.com ", "expires_at": future, "onsite_interviews": true,
		})
		rr := executeRequest(req, http.HandlerFunc(app.createSponsorAccessHandler))
		checkResponseCode(t, http.StatusCreated, rr.Code)

		resp := decodeSponsorAccessResponse(t, rr)
		assert.Equal(t, "acme.com", *resp.Domain)
		assert.Empty(t, resp.ExistingUsers)
		assert.Equal(t, 0, resp.ExistingUserCount)
		mockAccess.AssertExpectations(t)
		mockUsers.AssertExpectations(t)
	})

	t.Run("lists the accounts an email grant already matches", func(t *testing.T) {
		app := newTestApplication(t)
		app.store.SponsorAccess.(*storemock.MockSponsorAccessStore).On("Create", mock.Anything, mock.Anything).Return(nil).Once()
		existing := &store.UserSearchResult{
			Users:      []store.UserListItem{{ID: "user-1", Email: "a@acme.com", Role: store.RoleHacker}},
			TotalCount: 1,
		}
		mockUsers := app.store.Users.(*storemock.MockUsersStore)
		mockUsers.On("ListByEmailOrDomain", mock.Anything, "a@acme.com", "", existingUsersLimit).Return(existing, nil).Once()

		req := jsonRequest(t, http.MethodPost, map[string]any{"sponsor_id": testSponsorID, "email": "A@acme.com", "expires_at": future})
		rr := executeRequest(req, http.HandlerFunc(app.createSponsorAccessHandler))
		checkResponseCode(t, http.StatusCreated, rr.Code)

		resp := decodeSponsorAccessResponse(t, rr)
		require.Len(t, resp.ExistingUsers, 1)
		assert.Equal(t, "user-1", resp.ExistingUsers[0].ID)
		assert.Equal(t, store.RoleHacker, resp.ExistingUsers[0].Role)
		assert.Equal(t, 1, resp.ExistingUserCount)
		mockUsers.AssertExpectations(t)
	})

	t.Run("does not grant when the account lookup fails", func(t *testing.T) {
		app := newTestApplication(t)
		mockAccess := app.store.SponsorAccess.(*storemock.MockSponsorAccessStore)
		app.store.Users.(*storemock.MockUsersStore).On("ListByEmailOrDomain", mock.Anything, "a@acme.com", "", existingUsersLimit).
			Return(nil, errors.New("db down")).Once()

		req := jsonRequest(t, http.MethodPost, map[string]any{"sponsor_id": testSponsorID, "email": "a@acme.com", "expires_at": future})
		rr := executeRequest(req, http.HandlerFunc(app.createSponsorAccessHandler))
		checkResponseCode(t, http.StatusInternalServerError, rr.Code)
		mockAccess.AssertNotCalled(t, "Create", mock.Anything, mock.Anything)
	})

	rejected := map[string]map[string]any{
		"both email and domain": {"sponsor_id": testSponsorID, "email": "a@acme.com", "domain": "acme.com", "expires_at": future},
		"neither":               {"sponsor_id": testSponsorID, "expires_at": future},
		"public domain":         {"sponsor_id": testSponsorID, "domain": "gmail.com", "expires_at": future},
		"past expiry":           {"sponsor_id": testSponsorID, "email": "a@acme.com", "expires_at": time.Now().Add(-time.Hour)},
		"bad email":             {"sponsor_id": testSponsorID, "email": "not-an-email", "expires_at": future},
		"bad sponsor id":        {"sponsor_id": "nope", "email": "a@acme.com", "expires_at": future},
	}
	for name, body := range rejected {
		t.Run("rejects "+name, func(t *testing.T) {
			app := newTestApplication(t)
			rr := executeRequest(jsonRequest(t, http.MethodPost, body), http.HandlerFunc(app.createSponsorAccessHandler))
			checkResponseCode(t, http.StatusBadRequest, rr.Code)
		})
	}

	t.Run("unknown sponsor is a 404", func(t *testing.T) {
		app := newTestApplication(t)
		noExistingUsers(app)
		app.store.SponsorAccess.(*storemock.MockSponsorAccessStore).On("Create", mock.Anything, mock.Anything).Return(store.ErrNotFound)
		req := jsonRequest(t, http.MethodPost, map[string]any{"sponsor_id": testSponsorID, "email": "a@acme.com", "expires_at": future})
		rr := executeRequest(req, http.HandlerFunc(app.createSponsorAccessHandler))
		checkResponseCode(t, http.StatusNotFound, rr.Code)
	})

	t.Run("duplicate is a 409", func(t *testing.T) {
		app := newTestApplication(t)
		noExistingUsers(app)
		app.store.SponsorAccess.(*storemock.MockSponsorAccessStore).On("Create", mock.Anything, mock.Anything).Return(store.ErrConflict)
		req := jsonRequest(t, http.MethodPost, map[string]any{"sponsor_id": testSponsorID, "email": "a@acme.com", "expires_at": future})
		rr := executeRequest(req, http.HandlerFunc(app.createSponsorAccessHandler))
		checkResponseCode(t, http.StatusConflict, rr.Code)
	})
}

func TestUpdateAndDeleteSponsorAccess(t *testing.T) {
	future := time.Now().Add(24 * time.Hour)

	t.Run("update returns the entry with the accounts it now matches", func(t *testing.T) {
		app := newTestApplication(t)
		app.store.SponsorAccess.(*storemock.MockSponsorAccessStore).
			On("Update", mock.Anything, mock.MatchedBy(func(a *store.SponsorAccess) bool { return a.ID == testSponsorAccessID })).
			Return(nil).Once()
		existing := &store.UserSearchResult{
			Users: []store.UserListItem{
				{ID: "admin-1", Email: "ops@acme.com", Role: store.RoleAdmin},
				{ID: "user-1", Email: "a@acme.com", Role: store.RoleHacker},
			},
			TotalCount: 2,
		}
		app.store.Users.(*storemock.MockUsersStore).On("ListByEmailOrDomain", mock.Anything, "", "acme.com", existingUsersLimit).Return(existing, nil).Once()

		req := withAccessParam(jsonRequest(t, http.MethodPut, map[string]any{
			"sponsor_id": testSponsorID, "domain": "acme.com", "expires_at": future,
		}), testSponsorAccessID)
		rr := executeRequest(req, http.HandlerFunc(app.updateSponsorAccessHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		resp := decodeSponsorAccessResponse(t, rr)
		assert.Equal(t, testSponsorAccessID, resp.ID)
		assert.Len(t, resp.ExistingUsers, 2)
		assert.Equal(t, 2, resp.ExistingUserCount)
	})

	t.Run("update of a missing entry is a 404", func(t *testing.T) {
		app := newTestApplication(t)
		noExistingUsers(app)
		app.store.SponsorAccess.(*storemock.MockSponsorAccessStore).
			On("Update", mock.Anything, mock.MatchedBy(func(a *store.SponsorAccess) bool { return a.ID == testSponsorAccessID })).
			Return(store.ErrNotFound)
		req := withAccessParam(jsonRequest(t, http.MethodPut, map[string]any{
			"sponsor_id": testSponsorID, "email": "a@acme.com", "expires_at": future,
		}), testSponsorAccessID)
		rr := executeRequest(req, http.HandlerFunc(app.updateSponsorAccessHandler))
		checkResponseCode(t, http.StatusNotFound, rr.Code)
	})

	t.Run("delete returns 204", func(t *testing.T) {
		app := newTestApplication(t)
		app.store.SponsorAccess.(*storemock.MockSponsorAccessStore).On("Delete", mock.Anything, testSponsorAccessID).Return(nil)
		req := withAccessParam(jsonRequest(t, http.MethodDelete, nil), testSponsorAccessID)
		rr := executeRequest(req, http.HandlerFunc(app.deleteSponsorAccessHandler))
		checkResponseCode(t, http.StatusNoContent, rr.Code)
	})

	t.Run("delete of a missing entry is a 404", func(t *testing.T) {
		app := newTestApplication(t)
		app.store.SponsorAccess.(*storemock.MockSponsorAccessStore).On("Delete", mock.Anything, testSponsorAccessID).Return(store.ErrNotFound)
		req := withAccessParam(jsonRequest(t, http.MethodDelete, nil), testSponsorAccessID)
		rr := executeRequest(req, http.HandlerFunc(app.deleteSponsorAccessHandler))
		checkResponseCode(t, http.StatusNotFound, rr.Code)
	})
}

func TestSetSponsorPortalSettings(t *testing.T) {
	t.Run("saves a checkbox consent field and known fields", func(t *testing.T) {
		app := newTestApplication(t)
		settings := app.store.Settings.(*storemock.MockSettingsStore)
		settings.On("GetApplicationSchema", mock.Anything).Return(testSponsorSchema, nil)
		want := store.SponsorPortalSettings{ConsentField: "opt_in_sponsors", VisibleFields: []string{"major"}}
		settings.On("SetSponsorPortal", mock.Anything, want).Return(nil).Once()

		rr := executeRequest(jsonRequest(t, http.MethodPut, map[string]any{
			"consent_field": "opt_in_sponsors", "visible_fields": []string{"major"},
		}), http.HandlerFunc(app.setSponsorPortalSettingsHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)
		settings.AssertExpectations(t)
	})

	t.Run("saves a select interest answer", func(t *testing.T) {
		app := newTestApplication(t)
		settings := app.store.Settings.(*storemock.MockSettingsStore)
		settings.On("GetApplicationSchema", mock.Anything).Return(testSponsorSchema, nil)
		want := store.SponsorPortalSettings{VisibleFields: []string{}, InterestField: "level_of_study", InterestOption: "Senior"}
		settings.On("SetSponsorPortal", mock.Anything, want).Return(nil).Once()

		rr := executeRequest(jsonRequest(t, http.MethodPut, map[string]any{
			"visible_fields": []string{}, "interest_field": "level_of_study", "interest_option": "Senior",
		}), http.HandlerFunc(app.setSponsorPortalSettingsHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)
		settings.AssertExpectations(t)
	})

	rejected := map[string]map[string]any{
		"non-select interest":     {"visible_fields": []string{}, "interest_field": "major", "interest_option": "CS"},
		"unknown interest option": {"visible_fields": []string{}, "interest_field": "level_of_study", "interest_option": "PhD"},
		"interest without option": {"visible_fields": []string{}, "interest_field": "level_of_study"},
		"non-checkbox consent":    {"consent_field": "major", "visible_fields": []string{"major"}},
		"unknown consent":         {"consent_field": "nope", "visible_fields": []string{"major"}},
		"unknown field":           {"consent_field": "", "visible_fields": []string{"nope"}},
	}
	for name, body := range rejected {
		t.Run("rejects "+name, func(t *testing.T) {
			app := newTestApplication(t)
			app.store.Settings.(*storemock.MockSettingsStore).On("GetApplicationSchema", mock.Anything).Return(testSponsorSchema, nil)
			rr := executeRequest(jsonRequest(t, http.MethodPut, body), http.HandlerFunc(app.setSponsorPortalSettingsHandler))
			checkResponseCode(t, http.StatusBadRequest, rr.Code)
		})
	}
}
