package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/hackutd/harp/internal/store"
	"github.com/hackutd/harp/internal/store/storemock"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

const ctfTestSecret = "ctf-test-secret-do-not-log"

func ctfTestRequest(body, key string) *http.Request {
	req := httptest.NewRequest(http.MethodPost, "/v1/ctf/check-in", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if key != "" {
		req.Header.Set("X-CTF-API-Key", key)
	}
	return req
}

func assertCTFResponse(t *testing.T, rr *httptest.ResponseRecorder, status int, body string) {
	t.Helper()
	assert.Equal(t, status, rr.Code)
	assert.JSONEq(t, body, rr.Body.String())
	assert.Equal(t, "application/json", rr.Header().Get("Content-Type"))
	assert.Equal(t, "no-store", rr.Header().Get("Cache-Control"))
	assert.Empty(t, rr.Header().Get("Location"), "CTF must not be redirected")
}

func TestCTFCheckInAuthentication(t *testing.T) {
	for _, tc := range []struct {
		name   string
		secret string
		key    string
	}{
		{"missing key", ctfTestSecret, ""},
		{"wrong key", ctfTestSecret, "wrong"},
		{"marketing key cannot authenticate", ctfTestSecret, "test-api-key"},
		{"unset server secret", "", ctfTestSecret},
		{"both empty", "", ""},
		{"blank server secret", "   ", "   "},
	} {
		t.Run(tc.name, func(t *testing.T) {
			app := newTestApplication(t)
			app.config.auth.ctfSharedSecret = tc.secret
			// Even an invalid body must be rejected for authentication first.
			req := ctfTestRequest("invalid json", tc.key)
			req.Header.Set("X-API-Key", "test-api-key")
			rr := executeRequest(req, app.mount())
			assertCTFResponse(t, rr, http.StatusUnauthorized, `{"error":"unauthorized"}`)
			assert.Empty(t, app.store.Users.(*storemock.MockUsersStore).Calls)
		})
	}
}

func TestCTFCheckInInvalidEmail(t *testing.T) {
	for _, tc := range []struct {
		name string
		body string
	}{
		{"empty body", ""},
		{"malformed JSON", `{"email":`},
		{"missing email", `{}`},
		{"empty email", `{"email":""}`},
		{"whitespace email", `{"email":"  \t "}`},
		{"invalid email", `{"email":"not-an-email"}`},
		{"display name", `{"email":"Alice <alice@example.com>"}`},
		{"number email", `{"email":12}`},
		{"boolean email", `{"email":true}`},
		{"null email", `{"email":null}`},
		{"null body", `null`},
		{"array body", `["alice@example.com"]`},
		{"unknown field", `{"email":"alice@example.com","extra":true}`},
		{"second object", `{"email":"alice@example.com"}{}`},
		{"trailing null", `{"email":"alice@example.com"}null`},
		{"trailing garbage", `{"email":"alice@example.com"}x`},
		{"oversized body", `{"email":"alice@example.com"}` + strings.Repeat(" ", 4096)},
	} {
		t.Run(tc.name, func(t *testing.T) {
			app := newTestApplication(t)
			app.config.auth.ctfSharedSecret = ctfTestSecret
			rr := executeRequest(ctfTestRequest(tc.body, ctfTestSecret), app.mount())
			assertCTFResponse(t, rr, http.StatusBadRequest, `{"error":"invalid_email"}`)
			assert.Empty(t, app.store.Users.(*storemock.MockUsersStore).Calls)
		})
	}
}

func TestCTFCheckInLookup(t *testing.T) {
	standardTypes := []store.ScanType{
		{Name: "check_in", Category: store.ScanCategoryCheckIn, IsActive: true},
		{Name: "lunch", Category: store.ScanCategoryMeal, IsActive: true},
		{Name: "queue", Category: store.ScanCategoryWalkIn, IsActive: true},
	}
	// Use sensitive error text to ensure raw storage failures cannot leak.
	dbErr := errors.New("database failure for alice@example.com " + ctfTestSecret)
	for _, tc := range []struct {
		name         string
		userErr      error
		types        []store.ScanType
		settingsErr  error
		checkInTypes []string
		checkedIn    bool
		scanErr      error
		status       int
		body         string
	}{
		{name: "checked in", types: standardTypes, checkInTypes: []string{"check_in"}, checkedIn: true, status: 200, body: `{"checked_in":true}`},
		{name: "no check-in", types: standardTypes, checkInTypes: []string{"check_in"}, status: 200, body: `{"checked_in":false}`},
		{name: "unknown email", userErr: store.ErrNotFound, status: 200, body: `{"checked_in":false}`},
		{name: "custom and inactive check-in types", types: []store.ScanType{
			{Name: "door", Category: store.ScanCategoryCheckIn, IsActive: true},
			{Name: "old_door", Category: store.ScanCategoryCheckIn, IsActive: false},
			{Name: "lunch", Category: store.ScanCategoryMeal, IsActive: true},
		}, checkInTypes: []string{"door", "old_door"}, checkedIn: true, status: 200, body: `{"checked_in":true}`},
		{name: "inactive check-in alone still counts", types: []store.ScanType{
			{Name: "old_door", Category: store.ScanCategoryCheckIn, IsActive: false},
		}, checkInTypes: []string{"old_door"}, checkedIn: true, status: 200, body: `{"checked_in":true}`},
		{name: "user lookup failure", userErr: dbErr, status: 503, body: `{"error":"service_unavailable"}`},
		{name: "settings lookup failure", settingsErr: dbErr, status: 503, body: `{"error":"service_unavailable"}`},
		{name: "missing scan configuration", status: 503, body: `{"error":"service_unavailable"}`},
		{name: "no check-in categories", types: standardTypes[1:], status: 503, body: `{"error":"service_unavailable"}`},
		{name: "unusable check-in name", types: []store.ScanType{
			{Name: "  ", Category: store.ScanCategoryCheckIn},
		}, status: 503, body: `{"error":"service_unavailable"}`},
		{name: "scan lookup failure", types: standardTypes, checkInTypes: []string{"check_in"}, scanErr: dbErr, status: 503, body: `{"error":"service_unavailable"}`},
		{name: "scan lookup timeout", types: standardTypes, checkInTypes: []string{"check_in"}, scanErr: context.DeadlineExceeded, status: 503, body: `{"error":"service_unavailable"}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			app, logs := newObservedApplication(t)
			app.config.auth.ctfSharedSecret = ctfTestSecret
			users := app.store.Users.(*storemock.MockUsersStore)
			settings := app.store.Settings.(*storemock.MockSettingsStore)
			scans := app.store.Scans.(*storemock.MockScansStore)
			users.On("GetByEmail", mock.Anything, "alice@example.com").Return(&store.User{ID: "user-1"}, tc.userErr).Once()
			if tc.userErr == nil {
				settings.On("GetScanTypes", mock.Anything).Return(tc.types, tc.settingsErr).Once()
				if tc.settingsErr == nil && len(tc.checkInTypes) > 0 {
					scans.On("HasCheckIn", mock.Anything, "user-1", tc.checkInTypes).Return(tc.checkedIn, tc.scanErr).Once()
				}
			}
			// No cookies or bearer token: the shared key is sufficient. Both
			// surrounding whitespace and case are normalized before lookup.
			req := ctfTestRequest(`{"email":"  Alice@EXAMPLE.COM "}`+"\n", ctfTestSecret)
			rr := executeRequest(req, app.mount())
			assertCTFResponse(t, rr, tc.status, tc.body)
			users.AssertExpectations(t)
			settings.AssertExpectations(t)
			scans.AssertExpectations(t)

			access := logs.FilterMessage("request completed").All()
			require.Len(t, access, 1)
			fields := access[0].ContextMap()
			assert.Equal(t, "/v1/ctf/check-in", fields["route"])
			httpReq := fields["httpRequest"].(map[string]any)
			assert.Equal(t, tc.status, httpReq["status"])
			assert.NotEmpty(t, httpReq["latency"])
			for _, entry := range logs.All() {
				data, err := json.Marshal(entry.ContextMap())
				require.NoError(t, err)
				logged := entry.Message + string(data)
				assert.NotContains(t, strings.ToLower(logged), "alice@example.com")
				assert.NotContains(t, logged, ctfTestSecret)
				assert.NotContains(t, logged, "database failure")
			}
		})
	}
}

// These wrappers capture the context each storage call receives, so the test
// can check all three share the same bounded request context.
type ctfContextUsers struct {
	storemock.MockUsersStore
	get func(context.Context, string) (*store.User, error)
}

func (s *ctfContextUsers) GetByEmail(ctx context.Context, email string) (*store.User, error) {
	return s.get(ctx, email)
}

type ctfContextSettings struct {
	storemock.MockSettingsStore
	get func(context.Context) ([]store.ScanType, error)
}

func (s *ctfContextSettings) GetScanTypes(ctx context.Context) ([]store.ScanType, error) {
	return s.get(ctx)
}

type ctfContextScans struct {
	storemock.MockScansStore
	has func(context.Context, string, []string) (bool, error)
}

func (s *ctfContextScans) HasCheckIn(ctx context.Context, id string, types []string) (bool, error) {
	return s.has(ctx, id, types)
}

func TestCTFCheckInDeadline(t *testing.T) {
	for _, expires := range []bool{false, true} {
		name := "all lookups share the three-second deadline"
		if expires {
			name = "shorter request deadline expires as 503"
		}
		t.Run(name, func(t *testing.T) {
			app := newTestApplication(t)
			app.config.auth.ctfSharedSecret = ctfTestSecret
			var lookupCtx context.Context
			app.store.Users = &ctfContextUsers{get: func(ctx context.Context, email string) (*store.User, error) {
				lookupCtx = ctx
				deadline, ok := ctx.Deadline()
				require.True(t, ok)
				assert.LessOrEqual(t, time.Until(deadline), 3*time.Second)
				if !expires {
					assert.Greater(t, time.Until(deadline), 2*time.Second)
				}
				assert.Equal(t, "alice.test+ctf@example.com", email, "dots and plus tags remain intact")
				return &store.User{ID: "user-1"}, nil
			}}
			app.store.Settings = &ctfContextSettings{get: func(ctx context.Context) ([]store.ScanType, error) {
				require.Equal(t, lookupCtx, ctx)
				return []store.ScanType{{Name: "check_in", Category: store.ScanCategoryCheckIn}}, nil
			}}
			app.store.Scans = &ctfContextScans{has: func(ctx context.Context, id string, types []string) (bool, error) {
				require.Equal(t, lookupCtx, ctx)
				if expires {
					<-ctx.Done()
					return false, ctx.Err()
				}
				return true, nil
			}}
			req := ctfTestRequest(`{"email":"Alice.Test+CTF@example.com"}`, ctfTestSecret)
			if expires {
				ctx, cancel := context.WithTimeout(req.Context(), 25*time.Millisecond)
				defer cancel()
				req = req.WithContext(ctx)
			}
			rr := executeRequest(req, app.mount())
			if expires {
				assertCTFResponse(t, rr, 503, `{"error":"service_unavailable"}`)
			} else {
				assertCTFResponse(t, rr, 200, `{"checked_in":true}`)
			}
		})
	}
}
