package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/hackutd/harp/internal/store"
	"github.com/hackutd/harp/internal/store/storemock"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func withNotificationRouteParam(req *http.Request, id string) *http.Request {
	rctx := chi.NewRouteContext()
	rctx.URLParams.Add("notificationID", id)
	return req.WithContext(context.WithValue(req.Context(), chi.RouteCtxKey, rctx))
}

func newTestNotification(id string) store.ScheduledNotification {
	createdBy := "superadmin-1"
	return store.ScheduledNotification{
		ID:          id,
		Title:       "Applications closing soon",
		Body:        "Submit your application before midnight",
		ScheduledAt: time.Now().Add(time.Hour),
		CreatedBy:   &createdBy,
		CreatedAt:   time.Now(),
		UpdatedAt:   time.Now(),
	}
}

func TestListScheduledNotifications(t *testing.T) {
	app := newTestApplication(t)
	mockNotifs := app.store.ScheduledNotifications.(*storemock.MockScheduledNotificationsStore)

	t.Run("returns all notifications", func(t *testing.T) {
		notifications := []store.ScheduledNotification{
			newTestNotification("n-1"),
			newTestNotification("n-2"),
		}
		mockNotifs.On("List", mock.Anything).Return(notifications, nil).Once()

		req, err := http.NewRequest(http.MethodGet, "/", nil)
		require.NoError(t, err)
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.listScheduledNotificationsHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct {
			Data ScheduledNotificationListResponse `json:"data"`
		}
		err = json.NewDecoder(rr.Body).Decode(&body)
		require.NoError(t, err)
		assert.Len(t, body.Data.Notifications, 2)

		mockNotifs.AssertExpectations(t)
	})
}

func TestCreateScheduledNotification(t *testing.T) {
	t.Run("creates a notification", func(t *testing.T) {
		app := newTestApplication(t)
		mockNotifs := app.store.ScheduledNotifications.(*storemock.MockScheduledNotificationsStore)

		mockNotifs.On("Create", mock.Anything, mock.AnythingOfType("*store.ScheduledNotification")).Run(func(args mock.Arguments) {
			n := args.Get(1).(*store.ScheduledNotification)
			n.ID = "new-notif"
			if assert.NotNil(t, n.CreatedBy) {
				assert.Equal(t, "superadmin-1", *n.CreatedBy)
			}
		}).Return(nil).Once()

		body := `{"title":"Test","body":"Hello","scheduled_at":"2030-01-01T00:00:00Z","target_role":"hacker"}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScheduledNotificationHandler))
		checkResponseCode(t, http.StatusCreated, rr.Code)

		var respBody struct {
			Data store.ScheduledNotification `json:"data"`
		}
		err = json.NewDecoder(rr.Body).Decode(&respBody)
		require.NoError(t, err)
		assert.Equal(t, "new-notif", respBody.Data.ID)
		require.NotNil(t, respBody.Data.TargetRole)
		assert.Equal(t, store.RoleHacker, *respBody.Data.TargetRole)

		mockNotifs.AssertExpectations(t)
	})

	t.Run("normalizes app-relative URL and trims text", func(t *testing.T) {
		app := newTestApplication(t)
		mockNotifs := app.store.ScheduledNotifications.(*storemock.MockScheduledNotificationsStore)

		mockNotifs.On("Create", mock.Anything, mock.AnythingOfType("*store.ScheduledNotification")).Run(func(args mock.Arguments) {
			n := args.Get(1).(*store.ScheduledNotification)
			n.ID = "new-notif"
			assert.Equal(t, "Trimmed title", n.Title)
			assert.Equal(t, "Trimmed body", n.Body)
			require.NotNil(t, n.URL)
			assert.Equal(t, "/app/status?tab=next#review", *n.URL)
		}).Return(nil).Once()

		scheduledAt := time.Now().Add(2 * time.Hour).UTC().Format(time.RFC3339Nano)
		body := `{"title":"  Trimmed title  ","body":"  Trimmed body  ","scheduled_at":"` + scheduledAt + `","url":"  /app/status?tab=next#review  "}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScheduledNotificationHandler))
		checkResponseCode(t, http.StatusCreated, rr.Code)

		mockNotifs.AssertExpectations(t)
	})

	t.Run("targets a meal group and forces the hacker role", func(t *testing.T) {
		app := newTestApplication(t)
		mockNotifs := app.store.ScheduledNotifications.(*storemock.MockScheduledNotificationsStore)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)

		mockSettings.On("GetMealGroups", mock.Anything).Return([]string{"A", "B"}, nil).Once()
		mockNotifs.On("Create", mock.Anything, mock.AnythingOfType("*store.ScheduledNotification")).Run(func(args mock.Arguments) {
			n := args.Get(1).(*store.ScheduledNotification)
			if assert.NotNil(t, n.TargetMealGroup) {
				assert.Equal(t, "A", *n.TargetMealGroup)
			}
			if assert.NotNil(t, n.TargetRole) {
				assert.Equal(t, store.RoleHacker, *n.TargetRole)
			}
		}).Return(nil).Once()

		body := `{"title":"Lunch","body":"Group A, lunch is ready","scheduled_at":"2030-01-01T00:00:00Z","target_meal_group":"  A  "}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScheduledNotificationHandler))
		checkResponseCode(t, http.StatusCreated, rr.Code)

		mockSettings.AssertExpectations(t)
		mockNotifs.AssertExpectations(t)
	})

	t.Run("rejects an unknown meal group", func(t *testing.T) {
		app := newTestApplication(t)
		mockNotifs := app.store.ScheduledNotifications.(*storemock.MockScheduledNotificationsStore)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)

		mockSettings.On("GetMealGroups", mock.Anything).Return([]string{"A", "B"}, nil).Once()

		body := `{"title":"Lunch","body":"Hello","scheduled_at":"2030-01-01T00:00:00Z","target_meal_group":"Z"}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScheduledNotificationHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)

		mockNotifs.AssertNotCalled(t, "Create", mock.Anything)
	})

	t.Run("rejects a meal group with a staff role", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)

		body := `{"title":"Lunch","body":"Hello","scheduled_at":"2030-01-01T00:00:00Z","target_meal_group":"A","target_role":"admin"}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScheduledNotificationHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)

		mockSettings.AssertNotCalled(t, "GetMealGroups")
	})

	t.Run("rejects invalid target_role", func(t *testing.T) {
		app := newTestApplication(t)

		body := `{"title":"Test","body":"Hello","scheduled_at":"2030-01-01T00:00:00Z","target_role":"intern"}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScheduledNotificationHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	})

	t.Run("rejects missing scheduled_at", func(t *testing.T) {
		app := newTestApplication(t)

		body := `{"title":"Test","body":"Hello"}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScheduledNotificationHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	})

	t.Run("rejects external URL", func(t *testing.T) {
		app := newTestApplication(t)

		scheduledAt := time.Now().Add(2 * time.Hour).UTC().Format(time.RFC3339Nano)
		body := `{"title":"Test","body":"Hello","scheduled_at":"` + scheduledAt + `","url":"https://example.com/app"}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScheduledNotificationHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	})

	t.Run("rejects protocol-relative URL", func(t *testing.T) {
		app := newTestApplication(t)

		scheduledAt := time.Now().Add(2 * time.Hour).UTC().Format(time.RFC3339Nano)
		body := `{"title":"Test","body":"Hello","scheduled_at":"` + scheduledAt + `","url":"//example.com/app"}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScheduledNotificationHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	})

	t.Run("rejects schedules too close to now", func(t *testing.T) {
		app := newTestApplication(t)

		scheduledAt := time.Now().Add(30 * time.Second).UTC().Format(time.RFC3339Nano)
		body := `{"title":"Test","body":"Hello","scheduled_at":"` + scheduledAt + `"}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScheduledNotificationHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	})
}

func TestUpdateScheduledNotification(t *testing.T) {
	t.Run("updates a pending notification", func(t *testing.T) {
		app := newTestApplication(t)
		mockNotifs := app.store.ScheduledNotifications.(*storemock.MockScheduledNotificationsStore)

		mockNotifs.On("Update", mock.Anything, mock.AnythingOfType("*store.ScheduledNotification")).Return(nil).Once()

		body := `{"title":"Updated","body":"New body","scheduled_at":"2030-01-01T00:00:00Z"}`
		req, err := http.NewRequest(http.MethodPatch, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())
		req = withNotificationRouteParam(req, "n-1")

		rr := executeRequest(req, http.HandlerFunc(app.updateScheduledNotificationHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		mockNotifs.AssertExpectations(t)
	})

	t.Run("updates the meal group target", func(t *testing.T) {
		app := newTestApplication(t)
		mockNotifs := app.store.ScheduledNotifications.(*storemock.MockScheduledNotificationsStore)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)

		mockSettings.On("GetMealGroups", mock.Anything).Return([]string{"A", "B"}, nil).Once()
		mockNotifs.On("Update", mock.Anything, mock.MatchedBy(func(n *store.ScheduledNotification) bool {
			return n.ID == "n-1" && n.TargetMealGroup != nil && *n.TargetMealGroup == "B" &&
				n.TargetRole != nil && *n.TargetRole == store.RoleHacker
		})).Return(nil).Once()

		body := `{"title":"Dinner","body":"Group B","scheduled_at":"2030-01-01T00:00:00Z","target_meal_group":"B","target_role":"hacker"}`
		req, err := http.NewRequest(http.MethodPatch, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())
		req = withNotificationRouteParam(req, "n-1")

		rr := executeRequest(req, http.HandlerFunc(app.updateScheduledNotificationHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		mockNotifs.AssertExpectations(t)
	})

	t.Run("returns 409 if already sent", func(t *testing.T) {
		app := newTestApplication(t)
		mockNotifs := app.store.ScheduledNotifications.(*storemock.MockScheduledNotificationsStore)

		mockNotifs.On("Update", mock.Anything, mock.AnythingOfType("*store.ScheduledNotification")).Return(store.ErrConflict).Once()

		body := `{"title":"Updated","body":"New body","scheduled_at":"2030-01-01T00:00:00Z"}`
		req, err := http.NewRequest(http.MethodPatch, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())
		req = withNotificationRouteParam(req, "n-1")

		rr := executeRequest(req, http.HandlerFunc(app.updateScheduledNotificationHandler))
		checkResponseCode(t, http.StatusConflict, rr.Code)

		mockNotifs.AssertExpectations(t)
	})

	t.Run("returns 409 while a dispatcher is delivering it", func(t *testing.T) {
		app := newTestApplication(t)
		mockNotifs := app.store.ScheduledNotifications.(*storemock.MockScheduledNotificationsStore)

		mockNotifs.On("Update", mock.Anything, mock.AnythingOfType("*store.ScheduledNotification")).Return(store.ErrNotificationInFlight).Once()

		body := `{"title":"Updated","body":"New body","scheduled_at":"2030-01-01T00:00:00Z"}`
		req, err := http.NewRequest(http.MethodPatch, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())
		req = withNotificationRouteParam(req, "n-1")

		rr := executeRequest(req, http.HandlerFunc(app.updateScheduledNotificationHandler))
		checkResponseCode(t, http.StatusConflict, rr.Code)
		// Distinct from "already sent": the operator can simply retry this one.
		require.Contains(t, rr.Body.String(), "being delivered")

		mockNotifs.AssertExpectations(t)
	})

	t.Run("returns 404 if missing", func(t *testing.T) {
		app := newTestApplication(t)
		mockNotifs := app.store.ScheduledNotifications.(*storemock.MockScheduledNotificationsStore)

		mockNotifs.On("Update", mock.Anything, mock.AnythingOfType("*store.ScheduledNotification")).Return(store.ErrNotFound).Once()

		body := `{"title":"Updated","body":"New body","scheduled_at":"2030-01-01T00:00:00Z"}`
		req, err := http.NewRequest(http.MethodPatch, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())
		req = withNotificationRouteParam(req, "missing")

		rr := executeRequest(req, http.HandlerFunc(app.updateScheduledNotificationHandler))
		checkResponseCode(t, http.StatusNotFound, rr.Code)

		mockNotifs.AssertExpectations(t)
	})

	t.Run("rejects schedules too close to now", func(t *testing.T) {
		app := newTestApplication(t)

		scheduledAt := time.Now().Add(30 * time.Second).UTC().Format(time.RFC3339Nano)
		body := `{"title":"Updated","body":"New body","scheduled_at":"` + scheduledAt + `"}`
		req, err := http.NewRequest(http.MethodPatch, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())
		req = withNotificationRouteParam(req, "n-1")

		rr := executeRequest(req, http.HandlerFunc(app.updateScheduledNotificationHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	})
}

func TestDeleteScheduledNotification(t *testing.T) {
	t.Run("deletes a pending notification", func(t *testing.T) {
		app := newTestApplication(t)
		mockNotifs := app.store.ScheduledNotifications.(*storemock.MockScheduledNotificationsStore)

		mockNotifs.On("Delete", mock.Anything, "n-1").Return(nil).Once()

		req, err := http.NewRequest(http.MethodDelete, "/", nil)
		require.NoError(t, err)
		req = setUserContext(req, newSuperAdminUser())
		req = withNotificationRouteParam(req, "n-1")

		rr := executeRequest(req, http.HandlerFunc(app.deleteScheduledNotificationHandler))
		checkResponseCode(t, http.StatusNoContent, rr.Code)

		mockNotifs.AssertExpectations(t)
	})

	t.Run("deletes a sent notification", func(t *testing.T) {
		app := newTestApplication(t)
		mockNotifs := app.store.ScheduledNotifications.(*storemock.MockScheduledNotificationsStore)

		mockNotifs.On("Delete", mock.Anything, "n-1").Return(nil).Once()

		req, err := http.NewRequest(http.MethodDelete, "/", nil)
		require.NoError(t, err)
		req = setUserContext(req, newSuperAdminUser())
		req = withNotificationRouteParam(req, "n-1")

		rr := executeRequest(req, http.HandlerFunc(app.deleteScheduledNotificationHandler))
		checkResponseCode(t, http.StatusNoContent, rr.Code)

		mockNotifs.AssertExpectations(t)
	})
}

func TestGenerateScheduleNotifications(t *testing.T) {
	t.Run("generates reminders from schedule", func(t *testing.T) {
		app := newTestApplication(t)
		mockNotifs := app.store.ScheduledNotifications.(*storemock.MockScheduledNotificationsStore)

		result := &store.ScheduleNotificationGenerationResult{Created: 3, Skipped: 1}
		mockNotifs.On("GenerateFromSchedule", mock.Anything,
			10*time.Minute,
			mock.MatchedBy(func(role *store.UserRole) bool {
				return role != nil && *role == store.RoleHacker
			}),
			"superadmin-1",
			mock.AnythingOfType("time.Time"),
		).Return(result, nil).Once()

		body := `{"lead_minutes":10,"target_role":"hacker"}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.generateScheduleNotificationsHandler))
		checkResponseCode(t, http.StatusCreated, rr.Code)

		var respBody struct {
			Data store.ScheduleNotificationGenerationResult `json:"data"`
		}
		require.NoError(t, json.NewDecoder(rr.Body).Decode(&respBody))
		assert.Equal(t, 3, respBody.Data.Created)
		assert.Equal(t, 1, respBody.Data.Skipped)

		mockNotifs.AssertExpectations(t)
	})

	t.Run("rejects missing lead_minutes", func(t *testing.T) {
		app := newTestApplication(t)

		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(`{}`))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.generateScheduleNotificationsHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	})

	t.Run("rejects out-of-range lead_minutes", func(t *testing.T) {
		app := newTestApplication(t)

		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(`{"lead_minutes":5000}`))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.generateScheduleNotificationsHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	})

	t.Run("returns 500 on store error", func(t *testing.T) {
		app := newTestApplication(t)
		mockNotifs := app.store.ScheduledNotifications.(*storemock.MockScheduledNotificationsStore)

		mockNotifs.On("GenerateFromSchedule", mock.Anything,
			5*time.Minute,
			mock.Anything,
			"superadmin-1",
			mock.AnythingOfType("time.Time"),
		).Return(nil, errors.New("db down")).Once()

		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(`{"lead_minutes":5}`))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.generateScheduleNotificationsHandler))
		checkResponseCode(t, http.StatusInternalServerError, rr.Code)

		mockNotifs.AssertExpectations(t)
	})
}

func TestDelayScheduledNotifications(t *testing.T) {
	const idA = "aaaaaaaa-0000-0000-0000-000000000001"
	const idB = "aaaaaaaa-0000-0000-0000-000000000002"

	t.Run("delays deduplicated ids and counts skips", func(t *testing.T) {
		app := newTestApplication(t)
		mockNotifs := app.store.ScheduledNotifications.(*storemock.MockScheduledNotificationsStore)

		mockNotifs.On("Delay", mock.Anything, []string{idA, idB}, 15*time.Minute).Return(1, nil).Once()

		body := `{"ids":["` + idB + `","` + idA + `","` + idB + `"],"minutes":15}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.delayScheduledNotificationsHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var respBody struct {
			Data DelayScheduledNotificationsResult `json:"data"`
		}
		require.NoError(t, json.NewDecoder(rr.Body).Decode(&respBody))
		assert.Equal(t, 1, respBody.Data.Delayed)
		assert.Equal(t, 1, respBody.Data.Skipped)

		mockNotifs.AssertExpectations(t)
	})

	for name, body := range map[string]string{
		"no ids":           `{"ids":[],"minutes":15}`,
		"non-uuid id":      `{"ids":["n-1"],"minutes":15}`,
		"zero minutes":     `{"ids":["` + idA + `"],"minutes":0}`,
		"too many minutes": `{"ids":["` + idA + `"],"minutes":1441}`,
	} {
		t.Run("rejects "+name, func(t *testing.T) {
			app := newTestApplication(t)

			req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
			require.NoError(t, err)
			req.Header.Set("Content-Type", "application/json")
			req = setUserContext(req, newSuperAdminUser())

			rr := executeRequest(req, http.HandlerFunc(app.delayScheduledNotificationsHandler))
			checkResponseCode(t, http.StatusBadRequest, rr.Code)
		})
	}
}

func TestRequireRoleMiddleware_Notifications(t *testing.T) {
	t.Run("admin gets 403 on superadmin notification routes", func(t *testing.T) {
		app := newTestApplication(t)

		// Mount the role middleware directly with a handler that should never be called
		handler := app.RequireRoleMiddleware(store.RoleSuperAdmin)(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			t.Error("handler should not be called")
		}))

		req, err := http.NewRequest(http.MethodGet, "/", nil)
		require.NoError(t, err)
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, handler)
		checkResponseCode(t, http.StatusForbidden, rr.Code)
	})
}
