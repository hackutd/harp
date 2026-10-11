package main

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/hackutd/harp/internal/store"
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

func TestCreateSponsorAccess(t *testing.T) {
	future := time.Now().Add(30 * 24 * time.Hour)

	t.Run("grants a domain, normalized", func(t *testing.T) {
		app := newTestApplication(t)
		mockAccess := app.store.SponsorAccess.(*store.MockSponsorAccessStore)
		mockAccess.On("Create", mock.MatchedBy(func(a *store.SponsorAccess) bool {
			return a.Domain != nil && *a.Domain == "acme.com" && a.Email == nil && a.SponsorID == testSponsorID
		})).Return(nil).Once()

		req := jsonRequest(t, http.MethodPost, map[string]any{
			"sponsor_id": testSponsorID, "domain": " @ACME.com ", "expires_at": future,
		})
		rr := executeRequest(req, http.HandlerFunc(app.createSponsorAccessHandler))
		checkResponseCode(t, http.StatusCreated, rr.Code)
		mockAccess.AssertExpectations(t)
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
		app.store.SponsorAccess.(*store.MockSponsorAccessStore).On("Create", mock.Anything).Return(store.ErrNotFound)
		req := jsonRequest(t, http.MethodPost, map[string]any{"sponsor_id": testSponsorID, "email": "a@acme.com", "expires_at": future})
		rr := executeRequest(req, http.HandlerFunc(app.createSponsorAccessHandler))
		checkResponseCode(t, http.StatusNotFound, rr.Code)
	})

	t.Run("duplicate is a 409", func(t *testing.T) {
		app := newTestApplication(t)
		app.store.SponsorAccess.(*store.MockSponsorAccessStore).On("Create", mock.Anything).Return(store.ErrConflict)
		req := jsonRequest(t, http.MethodPost, map[string]any{"sponsor_id": testSponsorID, "email": "a@acme.com", "expires_at": future})
		rr := executeRequest(req, http.HandlerFunc(app.createSponsorAccessHandler))
		checkResponseCode(t, http.StatusConflict, rr.Code)
	})
}

func TestUpdateAndDeleteSponsorAccess(t *testing.T) {
	future := time.Now().Add(24 * time.Hour)

	t.Run("update of a missing entry is a 404", func(t *testing.T) {
		app := newTestApplication(t)
		app.store.SponsorAccess.(*store.MockSponsorAccessStore).
			On("Update", mock.MatchedBy(func(a *store.SponsorAccess) bool { return a.ID == testSponsorAccessID })).
			Return(store.ErrNotFound)
		req := withAccessParam(jsonRequest(t, http.MethodPut, map[string]any{
			"sponsor_id": testSponsorID, "email": "a@acme.com", "expires_at": future,
		}), testSponsorAccessID)
		rr := executeRequest(req, http.HandlerFunc(app.updateSponsorAccessHandler))
		checkResponseCode(t, http.StatusNotFound, rr.Code)
	})

	t.Run("delete returns 204", func(t *testing.T) {
		app := newTestApplication(t)
		app.store.SponsorAccess.(*store.MockSponsorAccessStore).On("Delete", testSponsorAccessID).Return(nil)
		req := withAccessParam(jsonRequest(t, http.MethodDelete, nil), testSponsorAccessID)
		rr := executeRequest(req, http.HandlerFunc(app.deleteSponsorAccessHandler))
		checkResponseCode(t, http.StatusNoContent, rr.Code)
	})

	t.Run("delete of a missing entry is a 404", func(t *testing.T) {
		app := newTestApplication(t)
		app.store.SponsorAccess.(*store.MockSponsorAccessStore).On("Delete", testSponsorAccessID).Return(store.ErrNotFound)
		req := withAccessParam(jsonRequest(t, http.MethodDelete, nil), testSponsorAccessID)
		rr := executeRequest(req, http.HandlerFunc(app.deleteSponsorAccessHandler))
		checkResponseCode(t, http.StatusNotFound, rr.Code)
	})
}

func TestSetSponsorPortalSettings(t *testing.T) {
	t.Run("saves a checkbox consent field and known fields", func(t *testing.T) {
		app := newTestApplication(t)
		settings := app.store.Settings.(*store.MockSettingsStore)
		settings.On("GetApplicationSchema").Return(testSponsorSchema, nil)
		want := store.SponsorPortalSettings{ConsentField: "opt_in_sponsors", VisibleFields: []string{"major"}}
		settings.On("SetSponsorPortal", want).Return(nil).Once()

		rr := executeRequest(jsonRequest(t, http.MethodPut, map[string]any{
			"consent_field": "opt_in_sponsors", "visible_fields": []string{"major"},
		}), http.HandlerFunc(app.setSponsorPortalSettingsHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)
		settings.AssertExpectations(t)
	})

	rejected := map[string]map[string]any{
		"non-checkbox consent": {"consent_field": "major", "visible_fields": []string{"major"}},
		"unknown consent":      {"consent_field": "nope", "visible_fields": []string{"major"}},
		"unknown field":        {"consent_field": "", "visible_fields": []string{"nope"}},
	}
	for name, body := range rejected {
		t.Run("rejects "+name, func(t *testing.T) {
			app := newTestApplication(t)
			app.store.Settings.(*store.MockSettingsStore).On("GetApplicationSchema").Return(testSponsorSchema, nil)
			rr := executeRequest(jsonRequest(t, http.MethodPut, body), http.HandlerFunc(app.setSponsorPortalSettingsHandler))
			checkResponseCode(t, http.StatusBadRequest, rr.Code)
		})
	}
}
