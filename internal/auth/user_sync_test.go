package auth

import (
	"context"
	"errors"
	"testing"

	"github.com/hackutd/harp/internal/store"
	"github.com/hackutd/harp/internal/store/storemock"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func TestResolveEmailConflict(t *testing.T) {
	existing := &store.User{
		ID:                "user-1",
		SuperTokensUserID: "st-prod",
		Email:             "hacker@example.com",
		Role:              store.RoleAdmin,
		AuthMethod:        store.AuthMethodPasswordless,
	}
	attempted := &store.User{
		SuperTokensUserID: "st-staging",
		Email:             "hacker@example.com",
		Role:              store.RoleHacker,
		AuthMethod:        store.AuthMethodPasswordless,
	}

	t.Run("relink disabled keeps refusing", func(t *testing.T) {
		s := storemock.New()
		users := s.Users.(*storemock.MockUsersStore)
		users.On("GetByEmail", mock.Anything, "hacker@example.com").Return(existing, nil)

		_, err := resolveEmailConflict(context.Background(), s, attempted, false)
		require.Error(t, err)
		users.AssertNotCalled(t, "UpdateSuperTokensID", mock.Anything, "user-1", "st-staging")
	})

	t.Run("relink enabled takes over the existing row", func(t *testing.T) {
		s := storemock.New()
		users := s.Users.(*storemock.MockUsersStore)
		users.On("GetByEmail", mock.Anything, "hacker@example.com").Return(existing, nil)
		relinked := *existing
		relinked.SuperTokensUserID = "st-staging"
		users.On("UpdateSuperTokensID", mock.Anything, "user-1", "st-staging").Return(&relinked, nil)

		user, err := resolveEmailConflict(context.Background(), s, attempted, true)
		require.NoError(t, err)
		assert.Equal(t, "st-staging", user.SuperTokensUserID)
		assert.Equal(t, store.RoleAdmin, user.Role)
	})

	t.Run("auth method mismatch is reported even with relink on", func(t *testing.T) {
		s := storemock.New()
		users := s.Users.(*storemock.MockUsersStore)
		users.On("GetByEmail", mock.Anything, "hacker@example.com").Return(existing, nil)
		google := *attempted
		google.AuthMethod = store.AuthMethodGoogle

		_, err := resolveEmailConflict(context.Background(), s, &google, true)
		var mismatch *AuthMethodMismatchError
		require.True(t, errors.As(err, &mismatch))
		assert.Equal(t, store.AuthMethodPasswordless, mismatch.Expected)
		users.AssertNotCalled(t, "UpdateSuperTokensID", mock.Anything, "user-1", "st-staging")
	})
}

func TestNewUserRole(t *testing.T) {
	t.Run("active sponsor access makes a sponsor", func(t *testing.T) {
		s := storemock.New()
		s.SponsorAccess.(*storemock.MockSponsorAccessStore).
			On("FindActive", mock.Anything, "recruiter@acme.com").Return(&store.SponsorAccess{ID: "sa-1"}, nil)

		role, err := newUserRole(context.Background(), s, "recruiter@acme.com")
		require.NoError(t, err)
		assert.Equal(t, store.RoleSponsor, role)
	})

	t.Run("no sponsor access makes a hacker", func(t *testing.T) {
		s := storemock.New()
		s.SponsorAccess.(*storemock.MockSponsorAccessStore).
			On("FindActive", mock.Anything, "hacker@utd.edu").Return(nil, store.ErrNotFound)

		role, err := newUserRole(context.Background(), s, "hacker@utd.edu")
		require.NoError(t, err)
		assert.Equal(t, store.RoleHacker, role)
	})

	t.Run("lookup failure is an error, not a silent hacker", func(t *testing.T) {
		s := storemock.New()
		s.SponsorAccess.(*storemock.MockSponsorAccessStore).
			On("FindActive", mock.Anything, "x@acme.com").Return(nil, errors.New("db down"))

		_, err := newUserRole(context.Background(), s, "x@acme.com")
		require.Error(t, err)
	})
}
