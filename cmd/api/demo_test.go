package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"

	"github.com/hackutd/harp/internal/db"
	"github.com/hackutd/harp/internal/store"
	"github.com/hackutd/harp/internal/store/storemock"
)

func demoLoginRequest(t *testing.T, body string) *http.Request {
	t.Helper()
	req, err := http.NewRequest(http.MethodPost, "/v1/demo/login", strings.NewReader(body))
	require.NoError(t, err)
	req.Header.Set("Content-Type", "application/json")
	return req
}

func TestDemoLoginOutsideDemo(t *testing.T) {
	app := newTestApplication(t)
	app.startDemoSession = func(http.ResponseWriter, *http.Request, string) error {
		t.Fatal("a session must never start outside the demo")
		return nil
	}

	t.Run("route is not mounted", func(t *testing.T) {
		rr := executeRequest(demoLoginRequest(t, `{"role":"super_admin"}`), app.mount())
		assert.NotEqual(t, http.StatusOK, rr.Code)
		assert.Empty(t, rr.Header().Values("Set-Cookie"))
	})

	t.Run("handler refuses on its own", func(t *testing.T) {
		rr := executeRequest(demoLoginRequest(t, `{"role":"super_admin"}`), http.HandlerFunc(app.demoLoginHandler))
		checkResponseCode(t, http.StatusNotFound, rr.Code)
	})

	t.Run("config reports disabled", func(t *testing.T) {
		req, err := http.NewRequest(http.MethodGet, "/", nil)
		require.NoError(t, err)
		rr := executeRequest(req, http.HandlerFunc(app.getDemoConfigHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct {
			Data DemoConfigResponse `json:"data"`
		}
		require.NoError(t, json.NewDecoder(rr.Body).Decode(&body))
		assert.Equal(t, DemoConfigResponse{}, body.Data)
	})
}

func TestDemoLogin(t *testing.T) {
	app := newTestApplication(t)
	app.config.env = envDemo
	app.config.demo.resetEvery = 24 * time.Hour
	mockUsers := app.store.Users.(*storemock.MockUsersStore)

	var started []string
	app.startDemoSession = func(_ http.ResponseWriter, _ *http.Request, superTokensID string) error {
		started = append(started, superTokensID)
		return nil
	}
	handler := http.HandlerFunc(app.demoLoginHandler)

	accounts := map[store.UserRole]string{
		store.RoleHacker:     db.DemoHackerSuperTokensID,
		store.RoleSuperAdmin: db.DemoSuperAdminSuperTokensID,
	}
	for role, superTokensID := range accounts {
		t.Run("signs in as "+string(role), func(t *testing.T) {
			started = nil
			mockUsers.On("GetBySuperTokensID", mock.Anything, superTokensID).
				Return(&store.User{ID: "u", SuperTokensUserID: superTokensID, Role: role}, nil).Once()

			rr := executeRequest(demoLoginRequest(t, `{"role":"`+string(role)+`"}`), handler)
			checkResponseCode(t, http.StatusOK, rr.Code)
			assert.Equal(t, []string{superTokensID}, started)
		})
	}

	t.Run("rejects other roles", func(t *testing.T) {
		started = nil
		for _, body := range []string{`{"role":"admin"}`, `{"role":"sponsor"}`, `{}`} {
			rr := executeRequest(demoLoginRequest(t, body), handler)
			checkResponseCode(t, http.StatusBadRequest, rr.Code)
		}
		assert.Empty(t, started)
	})

	t.Run("503 while the demo data is being rebuilt", func(t *testing.T) {
		started = nil
		app.rebuildDemo = func(context.Context) (bool, error) { return false, nil }
		mockUsers.On("GetBySuperTokensID", mock.Anything, db.DemoHackerSuperTokensID).
			Return(nil, store.ErrNotFound).Once()

		rr := executeRequest(demoLoginRequest(t, `{"role":"hacker"}`), handler)
		checkResponseCode(t, http.StatusServiceUnavailable, rr.Code)
		assert.Empty(t, started)
	})

	t.Run("rebuilds when a visitor deleted the account", func(t *testing.T) {
		started = nil
		rebuilds := 0
		app.rebuildDemo = func(context.Context) (bool, error) { rebuilds++; return true, nil }
		mockUsers.On("GetBySuperTokensID", mock.Anything, db.DemoHackerSuperTokensID).
			Return(nil, store.ErrNotFound).Once()
		mockUsers.On("GetBySuperTokensID", mock.Anything, db.DemoHackerSuperTokensID).
			Return(&store.User{ID: "u", Role: store.RoleHacker}, nil).Once()

		rr := executeRequest(demoLoginRequest(t, `{"role":"hacker"}`), handler)
		checkResponseCode(t, http.StatusOK, rr.Code)
		assert.Equal(t, 1, rebuilds)
		assert.Equal(t, []string{db.DemoHackerSuperTokensID}, started)
	})

	t.Run("rebuilds when a visitor changed the account's role", func(t *testing.T) {
		started = nil
		rebuilds := 0
		app.rebuildDemo = func(context.Context) (bool, error) { rebuilds++; return true, nil }
		mockUsers.On("GetBySuperTokensID", mock.Anything, db.DemoSuperAdminSuperTokensID).
			Return(&store.User{ID: "u", Role: store.RoleHacker}, nil).Once()
		mockUsers.On("GetBySuperTokensID", mock.Anything, db.DemoSuperAdminSuperTokensID).
			Return(&store.User{ID: "u", Role: store.RoleSuperAdmin}, nil).Once()

		rr := executeRequest(demoLoginRequest(t, `{"role":"super_admin"}`), handler)
		checkResponseCode(t, http.StatusOK, rr.Code)
		assert.Equal(t, 1, rebuilds)
		assert.Equal(t, []string{db.DemoSuperAdminSuperTokensID}, started)
	})

	t.Run("never signs in to an account with the wrong role", func(t *testing.T) {
		started = nil
		app.rebuildDemo = func(context.Context) (bool, error) { return false, nil }
		mockUsers.On("GetBySuperTokensID", mock.Anything, db.DemoSuperAdminSuperTokensID).
			Return(&store.User{ID: "u", Role: store.RoleHacker}, nil).Once()

		rr := executeRequest(demoLoginRequest(t, `{"role":"super_admin"}`), handler)
		checkResponseCode(t, http.StatusServiceUnavailable, rr.Code)
		assert.Empty(t, started)
	})

	t.Run("500 when the session cannot start", func(t *testing.T) {
		app.startDemoSession = func(http.ResponseWriter, *http.Request, string) error {
			return errors.New("core down")
		}
		mockUsers.On("GetBySuperTokensID", mock.Anything, db.DemoHackerSuperTokensID).
			Return(&store.User{ID: "u", Role: store.RoleHacker}, nil).Once()

		rr := executeRequest(demoLoginRequest(t, `{"role":"hacker"}`), handler)
		checkResponseCode(t, http.StatusInternalServerError, rr.Code)
	})

	t.Run("config reports the reset interval", func(t *testing.T) {
		req, err := http.NewRequest(http.MethodGet, "/", nil)
		require.NoError(t, err)
		rr := executeRequest(req, http.HandlerFunc(app.getDemoConfigHandler))

		var body struct {
			Data DemoConfigResponse `json:"data"`
		}
		require.NoError(t, json.NewDecoder(rr.Body).Decode(&body))
		assert.Equal(t, DemoConfigResponse{Enabled: true, ResetHours: 24}, body.Data)
	})
}
