package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/hackutd/harp/internal/store"
	"github.com/hackutd/harp/internal/store/storemock"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

const (
	hackerpackRootID = "3b163cec-7740-80be-a6c5-fb7358a42dac"
	hackerpackTextID = "4b163cec-7740-80be-a6c5-fb7358a42dac"
	hackerpackURL    = "https://hackutd-2026.notion.site/ebd/3b163cec774080bea6c5fb7358a42dac"
)

// fakeNotion serves a one-page hackerpack through loadPageChunk.
func fakeNotion(t *testing.T) http.RoundTripper {
	return chatTransport(func(r *http.Request) (*http.Response, error) {
		if r.URL.Host != "hackutd-2026.notion.site" || r.URL.Path != "/api/v3/loadPageChunk" {
			t.Errorf("unexpected Notion request to %s", r.URL)
			return chatJSONResponse(http.StatusNotFound, `{}`), nil
		}
		record := func(v map[string]any) map[string]any { return map[string]any{"value": v, "role": "reader"} }
		body, _ := json.Marshal(map[string]any{
			"cursor": map[string]any{"stack": []any{}},
			"recordMap": map[string]any{"block": map[string]any{
				hackerpackRootID: record(map[string]any{
					"id": hackerpackRootID, "type": "page", "alive": true,
					"properties": map[string]any{"title": [][]any{{"Zero Day Hackerpack"}}},
					"content":    []string{hackerpackTextID},
				}),
				hackerpackTextID: record(map[string]any{
					"id": hackerpackTextID, "type": "text", "alive": true,
					"properties": map[string]any{"title": [][]any{{"Park in Orange, Gold or Green spaces."}}},
				}),
			}},
		})
		return chatJSONResponse(http.StatusOK, string(body)), nil
	})
}

func refreshHackerpack(app *application) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodPost, "/", nil)
	return executeRequest(setUserContext(req, newSuperAdminUser()), http.HandlerFunc(app.refreshChatHackerpackHandler))
}

func decodeHackerpack(t *testing.T, rr *httptest.ResponseRecorder) ChatHackerpackResponse {
	t.Helper()
	var body struct {
		Data ChatHackerpackResponse `json:"data"`
	}
	require.NoError(t, json.Unmarshal(rr.Body.Bytes(), &body))
	return body.Data
}

func TestRefreshChatHackerpack(t *testing.T) {
	t.Run("reads the saved Notion link and stores its text", func(t *testing.T) {
		app := newTestApplication(t)
		app.notionClient = &http.Client{Transport: fakeNotion(t)}
		settings := app.store.Settings.(*storemock.MockSettingsStore)
		settings.On("GetChatHackerpackURL", mock.Anything).Return(hackerpackURL, nil)
		var saved *store.ChatHackerpack
		settings.On("SetChatHackerpack", mock.Anything, mock.MatchedBy(func(hp *store.ChatHackerpack) bool {
			return len(hp.Pages) == 1 &&
				hp.Pages[0].Title == "Zero Day Hackerpack" &&
				strings.Contains(hp.Pages[0].Text, "Park in Orange, Gold or Green spaces.") &&
				hp.SourceURL == hackerpackURL &&
				!hp.RefreshedAt.IsZero()
		})).Run(func(args mock.Arguments) {
			saved = args.Get(1).(*store.ChatHackerpack)
		}).Return(nil).Once()
		settings.On("GetChatHackerpack", mock.Anything).Return(func(context.Context) *store.ChatHackerpack { return saved }, nil)

		rr := refreshHackerpack(app)
		checkResponseCode(t, http.StatusOK, rr.Code)
		resp := decodeHackerpack(t, rr)
		assert.Equal(t, hackerpackURL, resp.URL)
		assert.Equal(t, hackerpackURL, resp.SourceURL)
		assert.Len(t, resp.Pages, 1)
		assert.Empty(t, resp.Warnings)
		assert.NotNil(t, resp.RefreshedAt)
		settings.AssertExpectations(t)
	})

	t.Run("400 before a link is saved", func(t *testing.T) {
		app := newTestApplication(t)
		app.store.Settings.(*storemock.MockSettingsStore).On("GetChatHackerpackURL", mock.Anything).Return("", nil)

		rr := refreshHackerpack(app)
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	})

	t.Run("keeps the previous copy when Notion can't be read", func(t *testing.T) {
		app := newTestApplication(t)
		app.notionClient = &http.Client{Transport: chatTransport(func(*http.Request) (*http.Response, error) {
			return nil, errors.New("connection refused")
		})}
		app.store.Settings.(*storemock.MockSettingsStore).On("GetChatHackerpackURL", mock.Anything).Return(hackerpackURL, nil)

		rr := refreshHackerpack(app)
		checkResponseCode(t, http.StatusBadGateway, rr.Code)
		app.store.Settings.(*storemock.MockSettingsStore).AssertNotCalled(t, "SetChatHackerpack", mock.Anything, mock.Anything)
	})
}

func TestUpdateChatHackerpackURL(t *testing.T) {
	put := func(app *application, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPut, "/", strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		return executeRequest(setUserContext(req, newSuperAdminUser()), http.HandlerFunc(app.updateChatHackerpackURLHandler))
	}

	t.Run("saves a Notion link, trimmed", func(t *testing.T) {
		app := newTestApplication(t)
		settings := app.store.Settings.(*storemock.MockSettingsStore)
		settings.On("SetChatHackerpackURL", mock.Anything, hackerpackURL).Return(nil).Once()
		settings.On("GetChatHackerpackURL", mock.Anything).Return(hackerpackURL, nil)
		settings.On("GetChatHackerpack", mock.Anything).Return((*store.ChatHackerpack)(nil), nil)

		rr := put(app, `{"url":"  `+hackerpackURL+`  "}`)
		checkResponseCode(t, http.StatusOK, rr.Code)
		assert.Equal(t, hackerpackURL, decodeHackerpack(t, rr).URL)
		settings.AssertExpectations(t)
	})

	t.Run("clears it when blank", func(t *testing.T) {
		app := newTestApplication(t)
		settings := app.store.Settings.(*storemock.MockSettingsStore)
		settings.On("SetChatHackerpackURL", mock.Anything, "").Return(nil).Once()
		settings.On("GetChatHackerpackURL", mock.Anything).Return("", nil)
		settings.On("GetChatHackerpack", mock.Anything).Return((*store.ChatHackerpack)(nil), nil)

		rr := put(app, `{"url":""}`)
		checkResponseCode(t, http.StatusOK, rr.Code)
		settings.AssertExpectations(t)
	})

	for name, body := range map[string]string{
		"not Notion":    `{"url":"https://example.com/3b163cec774080bea6c5fb7358a42dac"}`,
		"not https":     `{"url":"http://hackutd-2026.notion.site/3b163cec774080bea6c5fb7358a42dac"}`,
		"no page ID":    `{"url":"https://hackutd-2026.notion.site/"}`,
		"unknown field": `{"url":"","label":"x"}`,
	} {
		t.Run("rejects "+name, func(t *testing.T) {
			app := newTestApplication(t)
			rr := put(app, body)
			checkResponseCode(t, http.StatusBadRequest, rr.Code)
		})
	}
}

func TestGetChatHackerpack(t *testing.T) {
	app := newTestApplication(t)
	settings := app.store.Settings.(*storemock.MockSettingsStore)
	settings.On("GetChatHackerpackURL", mock.Anything).Return("https://hackutd-2027.notion.site/ebd/3b163cec774080bea6c5fb7358a42dac", nil)
	settings.On("GetChatHackerpack", mock.Anything).Return(&store.ChatHackerpack{
		SourceURL: hackerpackURL,
		Pages:     []store.ChatHackerpackPage{{Title: "Food", Text: "Lunch at noon."}, {Title: "Wi-Fi", Text: "CometNet"}},
	}, nil)

	req := httptest.NewRequest(http.MethodGet, "/", nil)
	rr := executeRequest(setUserContext(req, newSuperAdminUser()), http.HandlerFunc(app.getChatHackerpackHandler))
	checkResponseCode(t, http.StatusOK, rr.Code)
	resp := decodeHackerpack(t, rr)
	assert.Equal(t, len("Lunch at noon.")+len("CometNet"), resp.TotalChars)
	assert.NotEqual(t, resp.URL, resp.SourceURL, "a changed link shows as stale")
}
