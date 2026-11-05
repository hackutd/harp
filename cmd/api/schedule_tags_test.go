package main

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/hackutd/harp/internal/store"
	"github.com/hackutd/harp/internal/store/storemock"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func scheduleTagsRouter(app *application) chi.Router {
	r := chi.NewRouter()
	r.Get("/", app.listScheduleTagsHandler)
	r.Post("/", app.createScheduleTagHandler)
	r.Put("/{tagID}", app.updateScheduleTagHandler)
	r.Delete("/{tagID}", app.deleteScheduleTagHandler)
	return r
}

func scheduleTagRequest(t *testing.T, method, path, body string) *http.Request {
	t.Helper()
	req, err := http.NewRequest(method, path, strings.NewReader(body))
	require.NoError(t, err)
	req.Header.Set("Content-Type", "application/json")
	return setUserContext(req, newAdminUser())
}

func TestListScheduleTags(t *testing.T) {
	t.Run("returns 200 with tags", func(t *testing.T) {
		app := newTestApplication(t)
		mockTags := app.store.ScheduleTags.(*storemock.MockScheduleTagsStore)
		mockTags.On("List", mock.Anything).Return([]store.ScheduleTag{{ID: "tag-1", Name: "Food", Color: "green"}}, nil).Once()

		rr := executeRequest(scheduleTagRequest(t, http.MethodGet, "/", ""), scheduleTagsRouter(app))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var resp struct {
			Data ScheduleTagListResponse `json:"data"`
		}
		require.NoError(t, json.NewDecoder(rr.Body).Decode(&resp))
		require.Len(t, resp.Data.Tags, 1)
		assert.Equal(t, "green", resp.Data.Tags[0].Color)
		mockTags.AssertExpectations(t)
	})
}

func TestCreateScheduleTag(t *testing.T) {
	t.Run("returns 201 with the trimmed name", func(t *testing.T) {
		app := newTestApplication(t)
		mockTags := app.store.ScheduleTags.(*storemock.MockScheduleTagsStore)
		mockTags.On("Create", mock.Anything, mock.MatchedBy(func(tag *store.ScheduleTag) bool {
			return tag.Name == "Hacking" && tag.Color == "mint"
		})).Return(nil).Once()

		rr := executeRequest(
			scheduleTagRequest(t, http.MethodPost, "/", `{"name":"  Hacking ","color":"mint"}`),
			scheduleTagsRouter(app),
		)
		checkResponseCode(t, http.StatusCreated, rr.Code)
		mockTags.AssertExpectations(t)
	})

	t.Run("returns 400 for a color outside the palette", func(t *testing.T) {
		app := newTestApplication(t)
		rr := executeRequest(
			scheduleTagRequest(t, http.MethodPost, "/", `{"name":"Hacking","color":"#ff0000"}`),
			scheduleTagsRouter(app),
		)
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	})

	t.Run("returns 400 for a blank name", func(t *testing.T) {
		app := newTestApplication(t)
		rr := executeRequest(
			scheduleTagRequest(t, http.MethodPost, "/", `{"name":"   ","color":"red"}`),
			scheduleTagsRouter(app),
		)
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	})

	t.Run("returns 409 for a taken name", func(t *testing.T) {
		app := newTestApplication(t)
		mockTags := app.store.ScheduleTags.(*storemock.MockScheduleTagsStore)
		mockTags.On("Create", mock.Anything, mock.AnythingOfType("*store.ScheduleTag")).Return(store.ErrConflict).Once()

		rr := executeRequest(
			scheduleTagRequest(t, http.MethodPost, "/", `{"name":"food","color":"red"}`),
			scheduleTagsRouter(app),
		)
		checkResponseCode(t, http.StatusConflict, rr.Code)
	})
}

func TestUpdateScheduleTag(t *testing.T) {
	t.Run("returns 200 on success", func(t *testing.T) {
		app := newTestApplication(t)
		mockTags := app.store.ScheduleTags.(*storemock.MockScheduleTagsStore)
		mockTags.On("Update", mock.Anything, mock.MatchedBy(func(tag *store.ScheduleTag) bool {
			return tag.ID == "tag-1" && tag.Name == "Meals" && tag.Color == "yellow"
		})).Return(nil).Once()

		rr := executeRequest(
			scheduleTagRequest(t, http.MethodPut, "/tag-1", `{"name":"Meals","color":"yellow"}`),
			scheduleTagsRouter(app),
		)
		checkResponseCode(t, http.StatusOK, rr.Code)
		mockTags.AssertExpectations(t)
	})

	t.Run("returns 404 when not found", func(t *testing.T) {
		app := newTestApplication(t)
		mockTags := app.store.ScheduleTags.(*storemock.MockScheduleTagsStore)
		mockTags.On("Update", mock.Anything, mock.AnythingOfType("*store.ScheduleTag")).Return(store.ErrNotFound).Once()

		rr := executeRequest(
			scheduleTagRequest(t, http.MethodPut, "/missing", `{"name":"Meals","color":"yellow"}`),
			scheduleTagsRouter(app),
		)
		checkResponseCode(t, http.StatusNotFound, rr.Code)
	})

	t.Run("returns 409 when renamed onto another tag", func(t *testing.T) {
		app := newTestApplication(t)
		mockTags := app.store.ScheduleTags.(*storemock.MockScheduleTagsStore)
		mockTags.On("Update", mock.Anything, mock.AnythingOfType("*store.ScheduleTag")).Return(store.ErrConflict).Once()

		rr := executeRequest(
			scheduleTagRequest(t, http.MethodPut, "/tag-1", `{"name":"Required","color":"red"}`),
			scheduleTagsRouter(app),
		)
		checkResponseCode(t, http.StatusConflict, rr.Code)
	})
}

func TestDeleteScheduleTag(t *testing.T) {
	t.Run("returns 204 on success", func(t *testing.T) {
		app := newTestApplication(t)
		mockTags := app.store.ScheduleTags.(*storemock.MockScheduleTagsStore)
		mockTags.On("Delete", mock.Anything, "tag-1").Return(nil).Once()

		rr := executeRequest(scheduleTagRequest(t, http.MethodDelete, "/tag-1", ""), scheduleTagsRouter(app))
		checkResponseCode(t, http.StatusNoContent, rr.Code)
		mockTags.AssertExpectations(t)
	})

	t.Run("returns 404 when not found", func(t *testing.T) {
		app := newTestApplication(t)
		mockTags := app.store.ScheduleTags.(*storemock.MockScheduleTagsStore)
		mockTags.On("Delete", mock.Anything, "missing").Return(store.ErrNotFound).Once()

		rr := executeRequest(scheduleTagRequest(t, http.MethodDelete, "/missing", ""), scheduleTagsRouter(app))
		checkResponseCode(t, http.StatusNotFound, rr.Code)
	})
}
