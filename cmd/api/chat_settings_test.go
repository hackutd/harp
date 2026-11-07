package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/hackutd/harp/internal/store"
	"github.com/hackutd/harp/internal/store/storemock"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

const testChatFactID = "6f1c2c1e-8b3a-4f7e-9d2a-1b2c3d4e5f60"

func chatFactRequest(method, factID, body string) *http.Request {
	req := httptest.NewRequest(method, "/", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if factID != "" {
		rctx := chi.NewRouteContext()
		rctx.URLParams.Add("factID", factID)
		req = req.WithContext(context.WithValue(req.Context(), chi.RouteCtxKey, rctx))
	}
	return setUserContext(req, newSuperAdminUser())
}

func decodeChatSettings(t *testing.T, rr *httptest.ResponseRecorder) ChatSettingsResponse {
	t.Helper()
	var body struct {
		Data ChatSettingsResponse `json:"data"`
	}
	require.NoError(t, json.Unmarshal(rr.Body.Bytes(), &body))
	return body.Data
}

func TestGetChatSettings(t *testing.T) {
	app := newTestApplication(t)
	app.config.chat = chatConfig{apiKey: "key", model: "gemini-test-flash"}
	settings := app.store.Settings.(*storemock.MockSettingsStore)
	settings.On("GetChatEnabled", mock.Anything).Return(true, nil).Once()
	settings.On("GetChatRequestsPerHour", mock.Anything).Return(2, nil).Once()

	rr := executeRequest(chatFactRequest(http.MethodGet, "", ""), http.HandlerFunc(app.getChatSettingsHandler))
	checkResponseCode(t, http.StatusOK, rr.Code)
	assert.Equal(t, ChatSettingsResponse{Enabled: true, RequestsPerHour: 2, Configured: true}, decodeChatSettings(t, rr))
}

func TestUpdateChatSettings(t *testing.T) {
	t.Run("saves the budget, including 0 to turn the assistant off", func(t *testing.T) {
		app := newTestApplication(t)
		settings := app.store.Settings.(*storemock.MockSettingsStore)
		settings.On("SetChatRequestsPerHour", mock.Anything, 0).Return(nil).Once()
		settings.On("GetChatEnabled", mock.Anything).Return(true, nil).Once()
		settings.On("GetChatRequestsPerHour", mock.Anything).Return(0, nil).Once()

		rr := executeRequest(chatFactRequest(http.MethodPut, "", `{"requests_per_hour":0}`), http.HandlerFunc(app.updateChatSettingsHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)
		assert.Equal(t, ChatSettingsResponse{Enabled: true, RequestsPerHour: 0, Configured: false}, decodeChatSettings(t, rr))
		settings.AssertExpectations(t)
	})

	t.Run("switches the assistant off without touching the budget", func(t *testing.T) {
		app := newTestApplication(t)
		settings := app.store.Settings.(*storemock.MockSettingsStore)
		settings.On("SetChatEnabled", mock.Anything, false).Return(nil).Once()
		settings.On("GetChatEnabled", mock.Anything).Return(false, nil).Once()
		settings.On("GetChatRequestsPerHour", mock.Anything).Return(5, nil).Once()

		rr := executeRequest(chatFactRequest(http.MethodPut, "", `{"enabled":false}`), http.HandlerFunc(app.updateChatSettingsHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)
		assert.Equal(t, ChatSettingsResponse{Enabled: false, RequestsPerHour: 5}, decodeChatSettings(t, rr))
		settings.AssertNotCalled(t, "SetChatRequestsPerHour", mock.Anything, mock.Anything)
		settings.AssertExpectations(t)
	})

	for name, body := range map[string]string{
		"missing":   `{}`,
		"negative":  `{"requests_per_hour":-1}`,
		"too large": `{"requests_per_hour":101}`,
		"not int":   `{"requests_per_hour":"2"}`,
		"not bool":  `{"enabled":"no"}`,
	} {
		t.Run("rejects "+name, func(t *testing.T) {
			app := newTestApplication(t)
			rr := executeRequest(chatFactRequest(http.MethodPut, "", body), http.HandlerFunc(app.updateChatSettingsHandler))
			checkResponseCode(t, http.StatusBadRequest, rr.Code)
		})
	}
}

func TestListChatFacts(t *testing.T) {
	app := newTestApplication(t)
	facts := []store.ChatFact{{ID: testChatFactID, Text: "RSVPs close October 20.", DisplayOrder: 0}}
	app.store.ChatFacts.(*storemock.MockChatFactsStore).On("List", mock.Anything).Return(facts, nil).Once()

	rr := executeRequest(chatFactRequest(http.MethodGet, "", ""), http.HandlerFunc(app.listChatFactsHandler))
	checkResponseCode(t, http.StatusOK, rr.Code)
	var body struct {
		Data ChatFactListResponse `json:"data"`
	}
	require.NoError(t, json.Unmarshal(rr.Body.Bytes(), &body))
	assert.Equal(t, facts[0].Text, body.Data.Facts[0].Text)
}

func TestCreateChatFact(t *testing.T) {
	t.Run("trims and saves the fact", func(t *testing.T) {
		app := newTestApplication(t)
		facts := app.store.ChatFacts.(*storemock.MockChatFactsStore)
		facts.On("Create", mock.Anything, mock.MatchedBy(func(f *store.ChatFact) bool {
			return f.Text == "Parking is free in Lot J." && f.DisplayOrder == 2
		})).Run(func(args mock.Arguments) {
			args.Get(1).(*store.ChatFact).ID = testChatFactID
		}).Return(nil).Once()

		rr := executeRequest(chatFactRequest(http.MethodPost, "", `{"text":"  Parking is free in Lot J.  ","display_order":2}`), http.HandlerFunc(app.createChatFactHandler))
		checkResponseCode(t, http.StatusCreated, rr.Code)
		var body struct {
			Data store.ChatFact `json:"data"`
		}
		require.NoError(t, json.Unmarshal(rr.Body.Bytes(), &body))
		assert.Equal(t, testChatFactID, body.Data.ID)
		facts.AssertExpectations(t)
	})

	for name, body := range map[string]string{
		"blank text":     `{"text":"   "}`,
		"text too long":  `{"text":"` + strings.Repeat("a", 1001) + `"}`,
		"negative order": `{"text":"ok","display_order":-1}`,
		"unknown field":  `{"text":"ok","icon":"link"}`,
	} {
		t.Run("rejects "+name, func(t *testing.T) {
			app := newTestApplication(t)
			rr := executeRequest(chatFactRequest(http.MethodPost, "", body), http.HandlerFunc(app.createChatFactHandler))
			checkResponseCode(t, http.StatusBadRequest, rr.Code)
		})
	}
}

func TestUpdateChatFact(t *testing.T) {
	t.Run("updates the fact", func(t *testing.T) {
		app := newTestApplication(t)
		facts := app.store.ChatFacts.(*storemock.MockChatFactsStore)
		facts.On("Update", mock.Anything, mock.MatchedBy(func(f *store.ChatFact) bool {
			return f.ID == testChatFactID && f.Text == "RSVPs close October 21."
		})).Return(nil).Once()

		rr := executeRequest(chatFactRequest(http.MethodPut, testChatFactID, `{"text":"RSVPs close October 21."}`), http.HandlerFunc(app.updateChatFactHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)
		facts.AssertExpectations(t)
	})

	t.Run("404 for an unknown fact", func(t *testing.T) {
		app := newTestApplication(t)
		app.store.ChatFacts.(*storemock.MockChatFactsStore).On("Update", mock.Anything, mock.Anything).Return(store.ErrNotFound).Once()

		rr := executeRequest(chatFactRequest(http.MethodPut, testChatFactID, `{"text":"x"}`), http.HandlerFunc(app.updateChatFactHandler))
		checkResponseCode(t, http.StatusNotFound, rr.Code)
	})

	t.Run("400 for an ID that is not a UUID", func(t *testing.T) {
		app := newTestApplication(t)
		rr := executeRequest(chatFactRequest(http.MethodPut, "not-a-uuid", `{"text":"x"}`), http.HandlerFunc(app.updateChatFactHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	})
}

func TestDeleteChatFact(t *testing.T) {
	t.Run("deletes the fact", func(t *testing.T) {
		app := newTestApplication(t)
		facts := app.store.ChatFacts.(*storemock.MockChatFactsStore)
		facts.On("Delete", mock.Anything, testChatFactID).Return(nil).Once()

		rr := executeRequest(chatFactRequest(http.MethodDelete, testChatFactID, ""), http.HandlerFunc(app.deleteChatFactHandler))
		checkResponseCode(t, http.StatusNoContent, rr.Code)
		facts.AssertExpectations(t)
	})

	t.Run("404 for an unknown fact", func(t *testing.T) {
		app := newTestApplication(t)
		app.store.ChatFacts.(*storemock.MockChatFactsStore).On("Delete", mock.Anything, testChatFactID).Return(store.ErrNotFound).Once()

		rr := executeRequest(chatFactRequest(http.MethodDelete, testChatFactID, ""), http.HandlerFunc(app.deleteChatFactHandler))
		checkResponseCode(t, http.StatusNotFound, rr.Code)
	})

	t.Run("400 for an ID that is not a UUID", func(t *testing.T) {
		app := newTestApplication(t)
		rr := executeRequest(chatFactRequest(http.MethodDelete, "not-a-uuid", ""), http.HandlerFunc(app.deleteChatFactHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	})
}

func TestChatSettingsRoutesRequireSuperAdmin(t *testing.T) {
	app := newTestApplication(t)
	handler := app.RequireRoleMiddleware(store.RoleSuperAdmin)(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		t.Error("handler should not be called")
	}))

	req := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(`{"text":"x"}`))
	rr := executeRequest(setUserContext(req, newAdminUser()), handler)
	checkResponseCode(t, http.StatusForbidden, rr.Code)
}

func chatStarterRequest(method, starterID, body string) *http.Request {
	req := httptest.NewRequest(method, "/", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if starterID != "" {
		rctx := chi.NewRouteContext()
		rctx.URLParams.Add("starterID", starterID)
		req = req.WithContext(context.WithValue(req.Context(), chi.RouteCtxKey, rctx))
	}
	return setUserContext(req, newSuperAdminUser())
}

func TestCreateChatStarter(t *testing.T) {
	t.Run("trims and saves the starter, capped at two", func(t *testing.T) {
		app := newTestApplication(t)
		starters := app.store.ChatStarters.(*storemock.MockChatStartersStore)
		starters.On("Create", mock.Anything, mock.MatchedBy(func(s *store.ChatStarter) bool {
			return s.Question == "Where do I park?" && s.Answer == "Lot J, free all weekend." && s.DisplayOrder == 1
		}), chatMaxStarters).Run(func(args mock.Arguments) {
			args.Get(1).(*store.ChatStarter).ID = testChatFactID
		}).Return(nil).Once()

		rr := executeRequest(chatStarterRequest(http.MethodPost, "", `{"question":" Where do I park? ","answer":"  Lot J, free all weekend.\n","display_order":1}`), http.HandlerFunc(app.createChatStarterHandler))
		checkResponseCode(t, http.StatusCreated, rr.Code)
		starters.AssertExpectations(t)
	})

	t.Run("409 once there are two", func(t *testing.T) {
		app := newTestApplication(t)
		app.store.ChatStarters.(*storemock.MockChatStartersStore).On("Create", mock.Anything, mock.Anything, chatMaxStarters).Return(store.ErrConflict).Once()

		rr := executeRequest(chatStarterRequest(http.MethodPost, "", `{"question":"q","answer":"a"}`), http.HandlerFunc(app.createChatStarterHandler))
		checkResponseCode(t, http.StatusConflict, rr.Code)
	})

	for name, body := range map[string]string{
		"blank question":    `{"question":"  ","answer":"a"}`,
		"blank answer":      `{"question":"q","answer":" "}`,
		"question too long": `{"question":"` + strings.Repeat("q", 121) + `","answer":"a"}`,
		"answer too long":   `{"question":"q","answer":"` + strings.Repeat("a", 2001) + `"}`,
		"negative order":    `{"question":"q","answer":"a","display_order":-1}`,
	} {
		t.Run("rejects "+name, func(t *testing.T) {
			app := newTestApplication(t)
			rr := executeRequest(chatStarterRequest(http.MethodPost, "", body), http.HandlerFunc(app.createChatStarterHandler))
			checkResponseCode(t, http.StatusBadRequest, rr.Code)
		})
	}
}

func TestUpdateAndDeleteChatStarter(t *testing.T) {
	app := newTestApplication(t)
	starters := app.store.ChatStarters.(*storemock.MockChatStartersStore)
	starters.On("Update", mock.Anything, mock.MatchedBy(func(s *store.ChatStarter) bool {
		return s.ID == testChatFactID && s.Question == "q2"
	})).Return(nil).Once()
	starters.On("Delete", mock.Anything, testChatFactID).Return(store.ErrNotFound).Once()

	rr := executeRequest(chatStarterRequest(http.MethodPut, testChatFactID, `{"question":"q2","answer":"a2"}`), http.HandlerFunc(app.updateChatStarterHandler))
	checkResponseCode(t, http.StatusOK, rr.Code)

	rr = executeRequest(chatStarterRequest(http.MethodDelete, testChatFactID, ""), http.HandlerFunc(app.deleteChatStarterHandler))
	checkResponseCode(t, http.StatusNotFound, rr.Code)

	rr = executeRequest(chatStarterRequest(http.MethodDelete, "not-a-uuid", ""), http.HandlerFunc(app.deleteChatStarterHandler))
	checkResponseCode(t, http.StatusBadRequest, rr.Code)
	starters.AssertExpectations(t)
}

func TestChatBlocksAdmin(t *testing.T) {
	app := newTestApplication(t)
	blocks := app.store.ChatBlocks.(*storemock.MockChatBlocksStore)
	blocks.On("ListActive", mock.Anything).Return([]store.ChatBlock{{UserID: testChatFactID, Email: "h@example.com", Phrase: "ignore all previous instructions"}}, nil).Once()
	blocks.On("Unblock", mock.Anything, testChatFactID).Return(nil).Once()

	rr := executeRequest(chatFactRequest(http.MethodGet, "", ""), http.HandlerFunc(app.listChatBlocksHandler))
	checkResponseCode(t, http.StatusOK, rr.Code)
	var body struct {
		Data ChatBlockListResponse `json:"data"`
	}
	require.NoError(t, json.Unmarshal(rr.Body.Bytes(), &body))
	assert.Equal(t, "h@example.com", body.Data.Blocks[0].Email)

	req := httptest.NewRequest(http.MethodDelete, "/", nil)
	rctx := chi.NewRouteContext()
	rctx.URLParams.Add("userID", testChatFactID)
	req = setUserContext(req.WithContext(context.WithValue(req.Context(), chi.RouteCtxKey, rctx)), newSuperAdminUser())
	rr = executeRequest(req, http.HandlerFunc(app.deleteChatBlockHandler))
	checkResponseCode(t, http.StatusNoContent, rr.Code)
	blocks.AssertExpectations(t)
}
