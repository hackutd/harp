package main

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/hackutd/harp/internal/store"
	"github.com/hackutd/harp/internal/store/storemock"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func TestCheckEmailAuthMethod(t *testing.T) {
	app := newTestApplication(t)
	mux := app.mount()
	mockUsers := app.store.Users.(*storemock.MockUsersStore)

	t.Run("should return 400 when email param is missing", func(t *testing.T) {
		req, err := http.NewRequest(http.MethodGet, "/v1/auth/check-email", nil)
		require.NoError(t, err)

		rr := executeRequest(req, mux)
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	})

	t.Run("should return exists=false when email not found", func(t *testing.T) {
		mockUsers.On("GetByEmail", mock.Anything, "unknown@test.com").Return(nil, store.ErrNotFound).Once()

		req, err := http.NewRequest(http.MethodGet, "/v1/auth/check-email?email=unknown@test.com", nil)
		require.NoError(t, err)

		rr := executeRequest(req, mux)
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct {
			Data CheckEmailResponse `json:"data"`
		}
		err = json.NewDecoder(rr.Body).Decode(&body)
		require.NoError(t, err)

		assert.False(t, body.Data.Exists)
		assert.Nil(t, body.Data.AuthMethod)

		mockUsers.AssertExpectations(t)
	})

	t.Run("should return exists=true with auth method when email found", func(t *testing.T) {
		user := newTestUser()
		mockUsers.On("GetByEmail", mock.Anything, "hacker@test.com").Return(user, nil).Once()

		req, err := http.NewRequest(http.MethodGet, "/v1/auth/check-email?email=hacker@test.com", nil)
		require.NoError(t, err)

		rr := executeRequest(req, mux)
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct {
			Data CheckEmailResponse `json:"data"`
		}
		err = json.NewDecoder(rr.Body).Decode(&body)
		require.NoError(t, err)

		assert.True(t, body.Data.Exists)
		require.NotNil(t, body.Data.AuthMethod)
		assert.Equal(t, store.AuthMethodPasswordless, *body.Data.AuthMethod)

		mockUsers.AssertExpectations(t)
	})

	t.Run("should return 500 on store error", func(t *testing.T) {
		mockUsers.On("GetByEmail", mock.Anything, "error@test.com").Return(nil, assert.AnError).Once()

		req, err := http.NewRequest(http.MethodGet, "/v1/auth/check-email?email=error@test.com", nil)
		require.NoError(t, err)

		rr := executeRequest(req, mux)
		checkResponseCode(t, http.StatusInternalServerError, rr.Code)

		mockUsers.AssertExpectations(t)
	})
}

func TestGetCurrentUser(t *testing.T) {
	app := newTestApplication(t)
	mockAccess := app.store.SponsorAccess.(*storemock.MockSponsorAccessStore)

	t.Run("should return user when in context", func(t *testing.T) {
		user := newTestUser()
		mockAccess.On("FindActive", mock.Anything, user.Email).Return(nil, store.ErrNotFound).Once()

		req, err := http.NewRequest(http.MethodGet, "/v1/auth/me", nil)
		require.NoError(t, err)

		req = setUserContext(req, user)

		rr := executeRequest(req, http.HandlerFunc(app.getCurrentUserHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct {
			Data UserResponse `json:"data"`
		}
		err = json.NewDecoder(rr.Body).Decode(&body)
		require.NoError(t, err)

		assert.Equal(t, user.ID, body.Data.ID)
		assert.Equal(t, user.Email, body.Data.Email)
		assert.Equal(t, user.Role, body.Data.Role)
		assert.Equal(t, store.ThemeDark, body.Data.Theme)
		assert.Nil(t, body.Data.SponsorAccess)
		assert.True(t, validPersonCode(app.config.auth.scanCodeKey, user.ID, body.Data.ScanKey),
			"scanKey must sign the user's QR code")
		mockAccess.AssertExpectations(t)
	})

	t.Run("offers the sponsor portal to a hacker with active access", func(t *testing.T) {
		user := newTestUser()
		expires := time.Now().Add(24 * time.Hour).Truncate(time.Second)
		mockAccess.On("FindActive", mock.Anything, user.Email).Return(&store.SponsorAccess{
			ID: testSponsorAccessID, SponsorName: "Acme", ExpiresAt: expires,
		}, nil).Once()

		req, err := http.NewRequest(http.MethodGet, "/v1/auth/me", nil)
		require.NoError(t, err)
		rr := executeRequest(setUserContext(req, user), http.HandlerFunc(app.getCurrentUserHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct {
			Data UserResponse `json:"data"`
		}
		require.NoError(t, json.NewDecoder(rr.Body).Decode(&body))
		require.NotNil(t, body.Data.SponsorAccess)
		assert.Equal(t, testSponsorAccessID, body.Data.SponsorAccess.ID)
		assert.Equal(t, "Acme", body.Data.SponsorAccess.SponsorName)
		assert.True(t, expires.Equal(body.Data.SponsorAccess.ExpiresAt))
		mockAccess.AssertExpectations(t)
	})

	t.Run("never offers it to admins or sponsors", func(t *testing.T) {
		for _, user := range []*store.User{newAdminUser(), newSuperAdminUser(), newSponsorUser()} {
			req, err := http.NewRequest(http.MethodGet, "/v1/auth/me", nil)
			require.NoError(t, err)
			rr := executeRequest(setUserContext(req, user), http.HandlerFunc(app.getCurrentUserHandler))
			checkResponseCode(t, http.StatusOK, rr.Code)

			var body struct {
				Data UserResponse `json:"data"`
			}
			require.NoError(t, json.NewDecoder(rr.Body).Decode(&body))
			assert.Nil(t, body.Data.SponsorAccess, "role %s", user.Role)
		}
		// No FindActive expectation was set, so a lookup would have failed the test.
		mockAccess.AssertExpectations(t)
	})

	t.Run("should return 500 when the access lookup fails", func(t *testing.T) {
		user := newTestUser()
		mockAccess.On("FindActive", mock.Anything, user.Email).Return(nil, assert.AnError).Once()

		req, err := http.NewRequest(http.MethodGet, "/v1/auth/me", nil)
		require.NoError(t, err)
		rr := executeRequest(setUserContext(req, user), http.HandlerFunc(app.getCurrentUserHandler))
		checkResponseCode(t, http.StatusInternalServerError, rr.Code)
		mockAccess.AssertExpectations(t)
	})

	t.Run("should return 401 when no user in context", func(t *testing.T) {
		req, err := http.NewRequest(http.MethodGet, "/v1/auth/me", nil)
		require.NoError(t, err)

		rr := executeRequest(req, http.HandlerFunc(app.getCurrentUserHandler))
		checkResponseCode(t, http.StatusUnauthorized, rr.Code)
	})
}
