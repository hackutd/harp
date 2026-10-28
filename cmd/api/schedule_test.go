package main

import (
	"encoding/json"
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

// helper to build a chi router with a URL param for testing handlers that read chi.URLParam
func scheduleRouter(app *application) chi.Router {
	r := chi.NewRouter()
	r.Put("/{scheduleID}", app.updateScheduleHandler)
	r.Delete("/{scheduleID}", app.deleteScheduleHandler)
	return r
}

func protectedScheduleMutationRouter(app *application) chi.Router {
	r := chi.NewRouter()
	r.With(app.AdminScheduleEditPermissionMiddleware).Post("/", app.createScheduleHandler)
	r.With(app.AdminScheduleEditPermissionMiddleware).Put("/{scheduleID}", app.updateScheduleHandler)
	r.With(app.AdminScheduleEditPermissionMiddleware).Delete("/{scheduleID}", app.deleteScheduleHandler)
	return r
}

func TestListSchedule(t *testing.T) {
	t.Run("returns 200 with items", func(t *testing.T) {
		app := newTestApplication(t)
		mockSchedule := app.store.Schedule.(*storemock.MockScheduleStore)

		items := []store.ScheduleItem{
			{
				ID:        "item-1",
				EventName: "Opening Ceremony",
				StartTime: time.Date(2026, 3, 14, 10, 0, 0, 0, time.UTC),
				EndTime:   time.Date(2026, 3, 14, 11, 0, 0, 0, time.UTC),
				Tags:      store.StringArray{},
			},
		}
		mockSchedule.On("List", mock.Anything).Return(items, nil).Once()

		req, err := http.NewRequest(http.MethodGet, "/", nil)
		require.NoError(t, err)
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.listScheduleHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct {
			Data ScheduleListResponse `json:"data"`
		}
		err = json.NewDecoder(rr.Body).Decode(&body)
		require.NoError(t, err)
		assert.Len(t, body.Data.Schedule, 1)

		mockSchedule.AssertExpectations(t)
	})
}

func TestGetAdminScheduleDateRange(t *testing.T) {
	app := newTestApplication(t)
	mockSettings := app.store.Settings.(*storemock.MockSettingsStore)

	t.Run("returns configured date range", func(t *testing.T) {
		start := "2026-03-13"
		end := "2026-03-15"
		mockSettings.On("GetHackathonDateRange", mock.Anything).Return(store.HackathonDateRange{
			StartDate: &start,
			EndDate:   &end,
		}, nil).Once()

		req, err := http.NewRequest(http.MethodGet, "/", nil)
		require.NoError(t, err)
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.getAdminScheduleDateRange))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct {
			Data HackathonDateRangeResponse `json:"data"`
		}
		err = json.NewDecoder(rr.Body).Decode(&body)
		require.NoError(t, err)
		require.NotNil(t, body.Data.StartDate)
		require.NotNil(t, body.Data.EndDate)
		assert.Equal(t, start, *body.Data.StartDate)
		assert.Equal(t, end, *body.Data.EndDate)
		assert.True(t, body.Data.Configured)

		mockSettings.AssertExpectations(t)
	})
}

func TestGetHackerScheduleDateRange(t *testing.T) {
	app := newTestApplication(t)
	mockSettings := app.store.Settings.(*storemock.MockSettingsStore)

	t.Run("returns configured date range for hacker", func(t *testing.T) {
		start := "2026-03-13"
		end := "2026-03-15"
		mockSettings.On("GetHackathonDateRange", mock.Anything).Return(store.HackathonDateRange{
			StartDate: &start,
			EndDate:   &end,
		}, nil).Once()

		req, err := http.NewRequest(http.MethodGet, "/", nil)
		require.NoError(t, err)
		req = setUserContext(req, newTestUser())

		rr := executeRequest(req, http.HandlerFunc(app.getHackerScheduleDateRange))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct {
			Data HackathonDateRangeResponse `json:"data"`
		}
		err = json.NewDecoder(rr.Body).Decode(&body)
		require.NoError(t, err)
		require.NotNil(t, body.Data.StartDate)
		require.NotNil(t, body.Data.EndDate)
		assert.Equal(t, start, *body.Data.StartDate)
		assert.Equal(t, end, *body.Data.EndDate)
		assert.True(t, body.Data.Configured)

		mockSettings.AssertExpectations(t)
	})

	t.Run("reports not configured when unset", func(t *testing.T) {
		mockSettings.On("GetHackathonDateRange", mock.Anything).Return(store.HackathonDateRange{}, nil).Once()

		req, err := http.NewRequest(http.MethodGet, "/", nil)
		require.NoError(t, err)
		req = setUserContext(req, newTestUser())

		rr := executeRequest(req, http.HandlerFunc(app.getHackerScheduleDateRange))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct {
			Data HackathonDateRangeResponse `json:"data"`
		}
		err = json.NewDecoder(rr.Body).Decode(&body)
		require.NoError(t, err)
		assert.False(t, body.Data.Configured)

		mockSettings.AssertExpectations(t)
	})
}

func TestCreateSchedule(t *testing.T) {
	t.Run("returns 201 on success", func(t *testing.T) {
		app := newTestApplication(t)
		mockSchedule := app.store.Schedule.(*storemock.MockScheduleStore)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		start := "2026-03-13"
		end := "2026-03-15"

		mockSettings.On("GetHackathonDateRange", mock.Anything).Return(store.HackathonDateRange{
			StartDate: &start,
			EndDate:   &end,
		}, nil).Once()
		mockSchedule.On("Create", mock.Anything, mock.AnythingOfType("*store.ScheduleItem")).Return(nil).Once()

		body := `{"event_name":"Opening Ceremony","start_time":"2026-03-14T10:00:00Z","end_time":"2026-03-14T11:00:00Z","location":"Main Hall","tags":["ceremony"]}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScheduleHandler))
		checkResponseCode(t, http.StatusCreated, rr.Code)

		var resp struct {
			Data ScheduleItemResponse `json:"data"`
		}
		err = json.NewDecoder(rr.Body).Decode(&resp)
		require.NoError(t, err)
		assert.Equal(t, "Opening Ceremony", resp.Data.Schedule.EventName)

		mockSettings.AssertExpectations(t)
		mockSchedule.AssertExpectations(t)
	})

	t.Run("returns 400 with missing event_name", func(t *testing.T) {
		app := newTestApplication(t)

		body := `{"start_time":"2026-03-14T10:00:00Z","end_time":"2026-03-14T11:00:00Z"}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScheduleHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	})
}

func TestUpdateSchedule(t *testing.T) {
	t.Run("returns 200 on success", func(t *testing.T) {
		app := newTestApplication(t)
		mockSchedule := app.store.Schedule.(*storemock.MockScheduleStore)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		r := scheduleRouter(app)
		start := "2026-03-13"
		end := "2026-03-15"

		mockSettings.On("GetHackathonDateRange", mock.Anything).Return(store.HackathonDateRange{
			StartDate: &start,
			EndDate:   &end,
		}, nil).Once()
		mockSchedule.On("Update", mock.Anything, mock.AnythingOfType("*store.ScheduleItem")).Return(nil).Once()

		body := `{"event_name":"Updated Ceremony","start_time":"2026-03-14T11:00:00Z","end_time":"2026-03-14T12:00:00Z","location":"Room B"}`
		req, err := http.NewRequest(http.MethodPut, "/item-1", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, r)
		checkResponseCode(t, http.StatusOK, rr.Code)

		var resp struct {
			Data ScheduleItemResponse `json:"data"`
		}
		err = json.NewDecoder(rr.Body).Decode(&resp)
		require.NoError(t, err)
		assert.Equal(t, "Updated Ceremony", resp.Data.Schedule.EventName)

		mockSettings.AssertExpectations(t)
		mockSchedule.AssertExpectations(t)
	})

	t.Run("returns 404 when not found", func(t *testing.T) {
		app := newTestApplication(t)
		mockSchedule := app.store.Schedule.(*storemock.MockScheduleStore)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		r := scheduleRouter(app)
		start := "2026-03-13"
		end := "2026-03-15"

		mockSettings.On("GetHackathonDateRange", mock.Anything).Return(store.HackathonDateRange{
			StartDate: &start,
			EndDate:   &end,
		}, nil).Once()
		mockSchedule.On("Update", mock.Anything, mock.AnythingOfType("*store.ScheduleItem")).Return(store.ErrNotFound).Once()

		body := `{"event_name":"Updated Ceremony","start_time":"2026-03-14T11:00:00Z","end_time":"2026-03-14T12:00:00Z"}`
		req, err := http.NewRequest(http.MethodPut, "/nonexistent", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, r)
		checkResponseCode(t, http.StatusNotFound, rr.Code)

		mockSettings.AssertExpectations(t)
		mockSchedule.AssertExpectations(t)
	})
}

func TestScheduleDateRangeValidation(t *testing.T) {
	t.Run("create returns 400 when hackathon date range is not configured", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)

		mockSettings.On("GetHackathonDateRange", mock.Anything).Return(store.HackathonDateRange{}, nil).Once()

		body := `{"event_name":"Opening Ceremony","start_time":"2026-03-14T10:00:00Z","end_time":"2026-03-14T11:00:00Z"}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScheduleHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)

		mockSettings.AssertExpectations(t)
	})

	t.Run("create returns 400 when event is outside configured date range", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		start := "2026-03-13"
		end := "2026-03-15"

		mockSettings.On("GetHackathonDateRange", mock.Anything).Return(store.HackathonDateRange{
			StartDate: &start,
			EndDate:   &end,
		}, nil).Once()

		body := `{"event_name":"Post Event","start_time":"2026-04-01T10:00:00Z","end_time":"2026-04-01T11:00:00Z"}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScheduleHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)

		mockSettings.AssertExpectations(t)
	})

	t.Run("create returns 400 when event spans multiple days", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		start := "2026-03-13"
		end := "2026-03-15"

		mockSettings.On("GetHackathonDateRange", mock.Anything).Return(store.HackathonDateRange{
			StartDate: &start,
			EndDate:   &end,
		}, nil).Once()

		body := `{"event_name":"Overnight","start_time":"2026-03-14T10:00:00Z","end_time":"2026-03-15T11:00:00Z"}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.createScheduleHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)

		mockSettings.AssertExpectations(t)
	})
}

func TestDeleteSchedule(t *testing.T) {
	t.Run("returns 204 on success", func(t *testing.T) {
		app := newTestApplication(t)
		mockSchedule := app.store.Schedule.(*storemock.MockScheduleStore)
		r := scheduleRouter(app)

		mockSchedule.On("Delete", mock.Anything, "item-1").Return(nil).Once()

		req, err := http.NewRequest(http.MethodDelete, "/item-1", nil)
		require.NoError(t, err)
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, r)
		checkResponseCode(t, http.StatusNoContent, rr.Code)

		mockSchedule.AssertExpectations(t)
	})

	t.Run("returns 404 when not found", func(t *testing.T) {
		app := newTestApplication(t)
		mockSchedule := app.store.Schedule.(*storemock.MockScheduleStore)
		r := scheduleRouter(app)

		mockSchedule.On("Delete", mock.Anything, "nonexistent").Return(store.ErrNotFound).Once()

		req, err := http.NewRequest(http.MethodDelete, "/nonexistent", nil)
		require.NoError(t, err)
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, r)
		checkResponseCode(t, http.StatusNotFound, rr.Code)

		mockSchedule.AssertExpectations(t)
	})
}

func TestScheduleMutationPermission(t *testing.T) {
	t.Run("admin receives 403 for create when admin schedule edits are disabled", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		r := protectedScheduleMutationRouter(app)

		mockSettings.On("GetAdminScheduleEditEnabled", mock.Anything).Return(false, nil).Once()

		body := `{"event_name":"Opening Ceremony","start_time":"2026-03-14T10:00:00Z","end_time":"2026-03-14T11:00:00Z"}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, r)
		checkResponseCode(t, http.StatusForbidden, rr.Code)
		mockSettings.AssertExpectations(t)
	})

	t.Run("admin receives 403 for update when admin schedule edits are disabled", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		r := protectedScheduleMutationRouter(app)

		mockSettings.On("GetAdminScheduleEditEnabled", mock.Anything).Return(false, nil).Once()

		body := `{"event_name":"Updated Ceremony","start_time":"2026-03-14T11:00:00Z","end_time":"2026-03-14T12:00:00Z"}`
		req, err := http.NewRequest(http.MethodPut, "/item-1", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, r)
		checkResponseCode(t, http.StatusForbidden, rr.Code)
		mockSettings.AssertExpectations(t)
	})

	t.Run("admin receives 403 for delete when admin schedule edits are disabled", func(t *testing.T) {
		app := newTestApplication(t)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		r := protectedScheduleMutationRouter(app)

		mockSettings.On("GetAdminScheduleEditEnabled", mock.Anything).Return(false, nil).Once()

		req, err := http.NewRequest(http.MethodDelete, "/item-1", nil)
		require.NoError(t, err)
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, r)
		checkResponseCode(t, http.StatusForbidden, rr.Code)
		mockSettings.AssertExpectations(t)
	})

	t.Run("admin can create when admin schedule edits are enabled", func(t *testing.T) {
		app := newTestApplication(t)
		mockSchedule := app.store.Schedule.(*storemock.MockScheduleStore)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		r := protectedScheduleMutationRouter(app)
		start := "2026-03-13"
		end := "2026-03-15"

		mockSettings.On("GetAdminScheduleEditEnabled", mock.Anything).Return(true, nil).Once()
		mockSettings.On("GetHackathonDateRange", mock.Anything).Return(store.HackathonDateRange{
			StartDate: &start,
			EndDate:   &end,
		}, nil).Once()
		mockSchedule.On("Create", mock.Anything, mock.AnythingOfType("*store.ScheduleItem")).Return(nil).Once()

		body := `{"event_name":"Opening Ceremony","start_time":"2026-03-14T10:00:00Z","end_time":"2026-03-14T11:00:00Z"}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newAdminUser())

		rr := executeRequest(req, r)
		checkResponseCode(t, http.StatusCreated, rr.Code)
		mockSettings.AssertExpectations(t)
		mockSchedule.AssertExpectations(t)
	})

	t.Run("super admin can create when admin schedule edits are disabled", func(t *testing.T) {
		app := newTestApplication(t)
		mockSchedule := app.store.Schedule.(*storemock.MockScheduleStore)
		mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
		r := protectedScheduleMutationRouter(app)
		start := "2026-03-13"
		end := "2026-03-15"

		mockSettings.On("GetHackathonDateRange", mock.Anything).Return(store.HackathonDateRange{
			StartDate: &start,
			EndDate:   &end,
		}, nil).Once()
		mockSchedule.On("Create", mock.Anything, mock.AnythingOfType("*store.ScheduleItem")).Return(nil).Once()

		body := `{"event_name":"Opening Ceremony","start_time":"2026-03-14T10:00:00Z","end_time":"2026-03-14T11:00:00Z"}`
		req, err := http.NewRequest(http.MethodPost, "/", strings.NewReader(body))
		require.NoError(t, err)
		req.Header.Set("Content-Type", "application/json")
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, r)
		checkResponseCode(t, http.StatusCreated, rr.Code)
		mockSettings.AssertExpectations(t)
		mockSchedule.AssertExpectations(t)
	})
}

func TestGetScheduleEditPermission(t *testing.T) {
	tests := []struct {
		name        string
		user        *store.User
		readSetting bool // the super admin path must not read the setting
		want        bool
	}{
		{"admin with schedule edits enabled", newAdminUser(), true, true},
		{"admin with schedule edits disabled", newAdminUser(), true, false},
		{"super admin always allowed", newSuperAdminUser(), false, true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			app := newTestApplication(t)
			mockSettings := app.store.Settings.(*storemock.MockSettingsStore)
			if tt.readSetting {
				mockSettings.On("GetAdminScheduleEditEnabled", mock.Anything).Return(tt.want, nil).Once()
			}

			req, err := http.NewRequest(http.MethodGet, "/", nil)
			require.NoError(t, err)
			req = setUserContext(req, tt.user)

			rr := executeRequest(req, http.HandlerFunc(app.getScheduleEditPermissionHandler))
			checkResponseCode(t, http.StatusOK, rr.Code)

			var body struct {
				Data ScheduleEditPermissionResponse `json:"data"`
			}
			require.NoError(t, json.NewDecoder(rr.Body).Decode(&body))
			assert.Equal(t, tt.want, body.Data.Enabled)
			mockSettings.AssertExpectations(t)
		})
	}
}
