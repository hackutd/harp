package main

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/hackutd/harp/internal/store"
	"github.com/hackutd/harp/internal/store/storemock"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func TestGetNotificationFeed(t *testing.T) {
	t.Run("returns sent notifications for the user's role", func(t *testing.T) {
		app := newTestApplication(t)
		mockNotifs := app.store.ScheduledNotifications.(*storemock.MockScheduledNotificationsStore)

		mockPersonal := app.store.UserNotifications.(*storemock.MockUserNotificationsStore)

		sentAt := time.Date(2026, 10, 11, 9, 0, 0, 0, time.UTC)
		notifications := []store.ScheduledNotification{
			{ID: "n-1", Title: "Doors open", Body: "Head to check-in", SentAt: &sentAt},
		}
		mockApps := app.store.Application.(*storemock.MockApplicationStore)
		mealGroup := "A"
		mockApps.On("GetMealGroupByUserID", mock.Anything, "user-1").Return(&mealGroup, nil).Once()
		mockNotifs.On("ListSentForUser", mock.Anything, store.RoleHacker, &mealGroup, notificationFeedLimit).Return(notifications, nil).Once()
		mockPersonal.On("ListForUser", mock.Anything, "user-1", notificationFeedLimit).Return([]store.UserNotification{
			{ID: "u-1", Title: "New connect request", CreatedAt: sentAt.Add(time.Hour)},
		}, nil).Once()

		seenAt := time.Date(2026, 10, 11, 12, 0, 0, 0, time.UTC)
		user := newTestUser()
		user.NotificationsSeenAt = &seenAt

		req, err := http.NewRequest(http.MethodGet, "/", nil)
		require.NoError(t, err)
		req = setUserContext(req, user)

		rr := executeRequest(req, http.HandlerFunc(app.getNotificationFeedHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct {
			Data NotificationFeedResponse `json:"data"`
		}
		err = json.NewDecoder(rr.Body).Decode(&body)
		require.NoError(t, err)
		require.Len(t, body.Data.Notifications, 2)
		assert.Equal(t, "u-1", body.Data.Notifications[0].ID, "newest first, personal merged in")
		assert.Equal(t, "n-1", body.Data.Notifications[1].ID)
		require.NotNil(t, body.Data.SeenAt)
		assert.True(t, seenAt.Equal(*body.Data.SeenAt))

		mockNotifs.AssertExpectations(t)
		mockPersonal.AssertExpectations(t)
	})

	t.Run("returns 500 when the store fails", func(t *testing.T) {
		app := newTestApplication(t)
		mockNotifs := app.store.ScheduledNotifications.(*storemock.MockScheduledNotificationsStore)

		mockApps := app.store.Application.(*storemock.MockApplicationStore)
		mockApps.On("GetMealGroupByUserID", mock.Anything, "user-1").Return(nil, nil).Once()
		mockNotifs.On("ListSentForUser", mock.Anything, store.RoleHacker, (*string)(nil), notificationFeedLimit).Return(nil, assert.AnError).Once()

		req, err := http.NewRequest(http.MethodGet, "/", nil)
		require.NoError(t, err)
		req = setUserContext(req, newTestUser())

		rr := executeRequest(req, http.HandlerFunc(app.getNotificationFeedHandler))
		checkResponseCode(t, http.StatusInternalServerError, rr.Code)

		mockNotifs.AssertExpectations(t)
	})

	t.Run("hacker without an application sees no group notifications", func(t *testing.T) {
		app := newTestApplication(t)
		mockNotifs := app.store.ScheduledNotifications.(*storemock.MockScheduledNotificationsStore)
		mockPersonal := app.store.UserNotifications.(*storemock.MockUserNotificationsStore)
		mockApps := app.store.Application.(*storemock.MockApplicationStore)

		mockApps.On("GetMealGroupByUserID", mock.Anything, "user-1").Return(nil, store.ErrNotFound).Once()
		mockNotifs.On("ListSentForUser", mock.Anything, store.RoleHacker, (*string)(nil), notificationFeedLimit).Return([]store.ScheduledNotification{}, nil).Once()
		mockPersonal.On("ListForUser", mock.Anything, "user-1", notificationFeedLimit).Return([]store.UserNotification{}, nil).Once()

		req, err := http.NewRequest(http.MethodGet, "/", nil)
		require.NoError(t, err)
		req = setUserContext(req, newTestUser())

		rr := executeRequest(req, http.HandlerFunc(app.getNotificationFeedHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		mockApps.AssertExpectations(t)
		mockNotifs.AssertExpectations(t)
	})

	t.Run("staff skip the meal group lookup", func(t *testing.T) {
		app := newTestApplication(t)
		mockNotifs := app.store.ScheduledNotifications.(*storemock.MockScheduledNotificationsStore)
		mockPersonal := app.store.UserNotifications.(*storemock.MockUserNotificationsStore)
		mockApps := app.store.Application.(*storemock.MockApplicationStore)

		admin := newAdminUser()
		mockNotifs.On("ListSentForUser", mock.Anything, store.RoleAdmin, (*string)(nil), notificationFeedLimit).Return([]store.ScheduledNotification{}, nil).Once()
		mockPersonal.On("ListForUser", mock.Anything, admin.ID, notificationFeedLimit).Return([]store.UserNotification{}, nil).Once()

		req, err := http.NewRequest(http.MethodGet, "/", nil)
		require.NoError(t, err)
		req = setUserContext(req, admin)

		rr := executeRequest(req, http.HandlerFunc(app.getNotificationFeedHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		mockApps.AssertNotCalled(t, "GetMealGroupByUserID", mock.Anything)
		mockNotifs.AssertExpectations(t)
	})
}

func TestMarkNotificationsSeen(t *testing.T) {
	cases := []struct {
		name     string
		storeErr error
		wantCode int
	}{
		{"marks notifications seen", nil, http.StatusNoContent},
		{"returns 404 when the user is gone", store.ErrNotFound, http.StatusNotFound},
		{"returns 500 when the store fails", assert.AnError, http.StatusInternalServerError},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			app := newTestApplication(t)
			mockUsers := app.store.Users.(*storemock.MockUsersStore)
			mockUsers.On("MarkNotificationsSeen", mock.Anything, "user-1").Return(tc.storeErr).Once()

			req, err := http.NewRequest(http.MethodPost, "/", nil)
			require.NoError(t, err)
			req = setUserContext(req, newTestUser())

			rr := executeRequest(req, http.HandlerFunc(app.markNotificationsSeenHandler))
			checkResponseCode(t, tc.wantCode, rr.Code)

			mockUsers.AssertExpectations(t)
		})
	}
}

func TestGetVapidPublicKey(t *testing.T) {
	t.Run("returns public key when configured", func(t *testing.T) {
		app := newTestApplication(t)
		app.config.vapid.publicKey = "test-public-key"

		req, err := http.NewRequest(http.MethodGet, "/", nil)
		require.NoError(t, err)
		req = setUserContext(req, newTestUser())

		rr := executeRequest(req, http.HandlerFunc(app.getVapidPublicKeyHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct {
			Data VapidPublicKeyResponse `json:"data"`
		}
		err = json.NewDecoder(rr.Body).Decode(&body)
		require.NoError(t, err)
		assert.Equal(t, "test-public-key", body.Data.PublicKey)
	})

	t.Run("returns 503 when not configured", func(t *testing.T) {
		app := newTestApplication(t)

		req, err := http.NewRequest(http.MethodGet, "/", nil)
		require.NoError(t, err)
		req = setUserContext(req, newTestUser())

		rr := executeRequest(req, http.HandlerFunc(app.getVapidPublicKeyHandler))
		checkResponseCode(t, http.StatusServiceUnavailable, rr.Code)
	})
}

func TestSubscribePush(t *testing.T) {
	t.Run("upserts the subscription on happy path", func(t *testing.T) {
		app := newTestApplication(t)
		app.config.vapid.publicKey = "test-public-key"
		mockSubs := app.store.PushSubscriptions.(*storemock.MockPushSubscriptionsStore)

		mockSubs.On("Upsert", mock.Anything, mock.AnythingOfType("*store.PushSubscription")).Run(func(args mock.Arguments) {
			sub := args.Get(1).(*store.PushSubscription)
			assert.Equal(t, "user-1", sub.UserID)
			assert.Equal(t, "https://fcm.googleapis.com/fcm/send/abc", sub.Endpoint)
		}).Return(nil).Once()

		body := `{"endpoint":"https://fcm.googleapis.com/fcm/send/abc","p256dh":"key","auth":"auth-secret","user_agent":"Chrome"}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newTestUser())

		rr := executeRequest(req, http.HandlerFunc(app.subscribePushHandler))
		checkResponseCode(t, http.StatusNoContent, rr.Code)

		mockSubs.AssertExpectations(t)
	})

	t.Run("accepts every push service browsers hand out by default", func(t *testing.T) {
		for _, endpoint := range []string{
			"https://fcm.googleapis.com/fcm/send/abc",
			"https://jmt17.google.com/fcm/send/abc",
			"https://updates.push.services.mozilla.com/wpush/v2/abc",
			"https://web.push.apple.com/abc",
			"https://wns2-bl2p.notify.windows.com/w/?token=abc",
		} {
			app := newTestApplication(t)
			app.config.vapid.publicKey = "test-public-key"
			mockSubs := app.store.PushSubscriptions.(*storemock.MockPushSubscriptionsStore)
			mockSubs.On("Upsert", mock.Anything, mock.AnythingOfType("*store.PushSubscription")).Return(nil).Once()

			body := `{"endpoint":"` + endpoint + `","p256dh":"key","auth":"auth-secret"}`
			req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
			require.NoError(t, err)
			req.Header.Set("Content-Type", "application/json")
			req = setUserContext(req, newTestUser())

			rr := executeRequest(req, http.HandlerFunc(app.subscribePushHandler))
			checkResponseCode(t, http.StatusNoContent, rr.Code)
			mockSubs.AssertExpectations(t)
		}
	})

	t.Run("returns 400 for endpoints off the push-service allowlist", func(t *testing.T) {
		for _, endpoint := range []string{
			"http://fcm.googleapis.com/fcm/send/abc",
			"https://10.0.0.5/admin",
			"https://169.254.169.254/computeMetadata/v1/",
			"https://evil.example.com/fcm.googleapis.com",
			"https://fcm.googleapis.com.evil.example.com/x",
			"https://user@fcm.googleapis.com/x",
		} {
			app := newTestApplication(t)
			app.config.vapid.publicKey = "test-public-key"
			mockSubs := app.store.PushSubscriptions.(*storemock.MockPushSubscriptionsStore)

			body := `{"endpoint":"` + endpoint + `","p256dh":"key","auth":"auth-secret"}`
			req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
			require.NoError(t, err)
			req.Header.Set("Content-Type", "application/json")
			req = setUserContext(req, newTestUser())

			rr := executeRequest(req, http.HandlerFunc(app.subscribePushHandler))
			checkResponseCode(t, http.StatusBadRequest, rr.Code)
			mockSubs.AssertNotCalled(t, "Upsert", mock.Anything, mock.Anything)
		}
	})

	t.Run("accepts subdomains of allowed hosts", func(t *testing.T) {
		for _, endpoint := range []string{
			"https://updates.push.services.mozilla.com/wpush/v2/abc",
			"https://web.push.apple.com/QAbc",
			"https://wns2-par02p.notify.windows.com/w/?token=abc",
		} {
			app := newTestApplication(t)
			app.config.vapid.publicKey = "test-public-key"
			mockSubs := app.store.PushSubscriptions.(*storemock.MockPushSubscriptionsStore)
			mockSubs.On("Upsert", mock.Anything, mock.AnythingOfType("*store.PushSubscription")).Return(nil).Once()

			body := `{"endpoint":"` + endpoint + `","p256dh":"key","auth":"auth-secret"}`
			req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
			require.NoError(t, err)
			req.Header.Set("Content-Type", "application/json")
			req = setUserContext(req, newTestUser())

			rr := executeRequest(req, http.HandlerFunc(app.subscribePushHandler))
			checkResponseCode(t, http.StatusNoContent, rr.Code)
			mockSubs.AssertExpectations(t)
		}
	})

	t.Run("returns 400 on missing endpoint", func(t *testing.T) {
		app := newTestApplication(t)
		app.config.vapid.publicKey = "test-public-key"

		body := `{"p256dh":"key","auth":"auth-secret"}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newTestUser())

		rr := executeRequest(req, http.HandlerFunc(app.subscribePushHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	})

	t.Run("returns 503 when not configured", func(t *testing.T) {
		app := newTestApplication(t)

		body := `{"endpoint":"https://example.com/x","p256dh":"key","auth":"a"}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newTestUser())

		rr := executeRequest(req, http.HandlerFunc(app.subscribePushHandler))
		checkResponseCode(t, http.StatusServiceUnavailable, rr.Code)
	})
}

func TestParsePushEndpointHosts(t *testing.T) {
	assert.Equal(t, defaultPushEndpointHosts, parsePushEndpointHosts(""))
	assert.Equal(t, defaultPushEndpointHosts, parsePushEndpointHosts(" , "))
	assert.Equal(t, []string{"push.example.com", "127.0.0.1"}, parsePushEndpointHosts(" Push.Example.com, 127.0.0.1 ,"))
}

func TestUnsubscribePush(t *testing.T) {
	t.Run("deletes the subscription on happy path", func(t *testing.T) {
		app := newTestApplication(t)
		mockSubs := app.store.PushSubscriptions.(*storemock.MockPushSubscriptionsStore)

		endpoint := "https://fcm.googleapis.com/fcm/send/abc"
		mockSubs.On("DeleteByEndpoint", mock.Anything, "user-1", endpoint).Return(nil).Once()

		body := `{"endpoint":"` + endpoint + `"}`
		req, err := http.NewRequest(http.MethodDelete, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newTestUser())

		rr := executeRequest(req, http.HandlerFunc(app.unsubscribePushHandler))
		checkResponseCode(t, http.StatusNoContent, rr.Code)

		mockSubs.AssertExpectations(t)
	})

	t.Run("returns 404 when missing", func(t *testing.T) {
		app := newTestApplication(t)
		mockSubs := app.store.PushSubscriptions.(*storemock.MockPushSubscriptionsStore)

		mockSubs.On("DeleteByEndpoint", mock.Anything, "user-1", "https://example.com/missing").Return(store.ErrNotFound).Once()

		body := `{"endpoint":"https://example.com/missing"}`
		req, err := http.NewRequest(http.MethodDelete, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newTestUser())

		rr := executeRequest(req, http.HandlerFunc(app.unsubscribePushHandler))
		checkResponseCode(t, http.StatusNotFound, rr.Code)

		mockSubs.AssertExpectations(t)
	})
}
