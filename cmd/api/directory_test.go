package main

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/hackutd/harp/internal/gcs"
	"github.com/hackutd/harp/internal/store"
	"github.com/hackutd/harp/internal/store/storemock"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

// directoryRouter mounts the directory routes the way api.go does, minus auth.
func directoryRouter(app *application) chi.Router {
	r := chi.NewRouter()
	r.Use(app.DirectoryAccessMiddleware)
	r.Get("/", app.listDirectoryHandler)
	r.Get("/teams", app.listDirectoryTeamsHandler)
	r.Get("/{userID}/photo", app.getDirectoryPhotoHandler)
	r.Put("/{userID}/hidden", app.setDirectoryHiddenHandler)
	r.Put("/me", app.updateMyDirectoryProfileHandler)
	r.Put("/me/hidden", app.setMyDirectoryHiddenHandler)
	r.Post("/{userID}/connect", app.connectDirectoryHandler)
	r.Post("/connections/{connectionID}/accept", app.acceptDirectoryConnectionHandler)
	r.Get("/sponsors/{sponsorID}", app.getDirectoryBoothHandler)
	r.Put("/sponsors/{sponsorID}/share", app.shareDirectoryBoothHandler)
	r.Delete("/sponsors/{sponsorID}/share", app.unshareDirectoryBoothHandler)
	return r
}

func memberOf(mockDir *storemock.MockDirectoryStore, userID string) {
	mockDir.On("GetStatus", mock.Anything, userID).Return(&store.DirectoryStatus{Member: true}, nil).Once()
}

// listsPage expects one list request: a page, the summary and the caller's card.
func listsPage(mockDir *storemock.MockDirectoryStore, userID string, includeHidden bool, f store.DirectoryFilter, members []store.DirectoryMember, total int) {
	mockDir.On("ListMembers", mock.Anything, userID, includeHidden, f).Return(members, total, nil).Once()
	mockDir.On("Summarize", mock.Anything, userID).Return(&store.DirectorySummary{Listed: total + 1, Companies: []string{}}, nil).Once()
	mockDir.On("GetMember", mock.Anything, userID, userID).Return(hackerMember(userID), nil).Once()
}

// activeSponsor makes the sponsor's access entry active, for Acme.
func activeSponsor(app *application, times int) {
	app.store.SponsorAccess.(*storemock.MockSponsorAccessStore).On("FindActive", mock.Anything, "recruiter@acme.com").
		Return(&store.SponsorAccess{SponsorID: "acme", SponsorName: "Acme"}, nil).Times(times)
}

func hackerMember(userID string) *store.DirectoryMember {
	return &store.DirectoryMember{UserID: userID, Role: store.DirectoryRoleHacker}
}

func TestDirectoryAccessMiddleware(t *testing.T) {
	t.Run("403 for a hacker without a confirmed RSVP", func(t *testing.T) {
		app := newTestApplication(t)
		mockDir := app.store.Directory.(*storemock.MockDirectoryStore)
		mockDir.On("GetStatus", mock.Anything, "user-1").Return(&store.DirectoryStatus{Member: false}, nil).Once()

		req, _ := http.NewRequest(http.MethodGet, "/", nil)
		rr := executeRequest(setUserContext(req, newTestUser()), directoryRouter(app))
		checkResponseCode(t, http.StatusForbidden, rr.Code)
		mockDir.AssertExpectations(t)
	})

	t.Run("organizers get in without an RSVP and see hidden cards", func(t *testing.T) {
		app := newTestApplication(t)
		mockDir := app.store.Directory.(*storemock.MockDirectoryStore)
		mockDir.On("GetStatus", mock.Anything, "admin-1").Return(&store.DirectoryStatus{}, nil).Once()
		listsPage(mockDir, "admin-1", true, store.DirectoryFilter{Limit: directoryPageSize}, []store.DirectoryMember{}, 0)

		req, _ := http.NewRequest(http.MethodGet, "/", nil)
		rr := executeRequest(setUserContext(req, newAdminUser()), directoryRouter(app))
		checkResponseCode(t, http.StatusOK, rr.Code)
		mockDir.AssertExpectations(t)
	})

	t.Run("403 for a sponsor whose access expired", func(t *testing.T) {
		app := newTestApplication(t)
		mockDir := app.store.Directory.(*storemock.MockDirectoryStore)
		mockDir.On("GetStatus", mock.Anything, "sponsor-1").Return(&store.DirectoryStatus{}, nil).Once()
		app.store.SponsorAccess.(*storemock.MockSponsorAccessStore).On("FindActive", mock.Anything, "recruiter@acme.com").
			Return(nil, store.ErrNotFound).Once()

		req, _ := http.NewRequest(http.MethodGet, "/", nil)
		rr := executeRequest(setUserContext(req, newSponsorUser()), directoryRouter(app))
		checkResponseCode(t, http.StatusForbidden, rr.Code)
	})

	t.Run("sponsors with active access browse without hidden cards", func(t *testing.T) {
		app := newTestApplication(t)
		mockDir := app.store.Directory.(*storemock.MockDirectoryStore)
		mockDir.On("GetStatus", mock.Anything, "sponsor-1").Return(&store.DirectoryStatus{}, nil).Once()
		activeSponsor(app, 1)
		listsPage(mockDir, "sponsor-1", false, store.DirectoryFilter{Limit: directoryPageSize}, []store.DirectoryMember{}, 0)

		req, _ := http.NewRequest(http.MethodGet, "/", nil)
		rr := executeRequest(setUserContext(req, newSponsorUser()), directoryRouter(app))
		checkResponseCode(t, http.StatusOK, rr.Code)
		mockDir.AssertExpectations(t)
	})
}

func TestGetDirectoryStatus(t *testing.T) {
	t.Run("organizers get access with their own welcome and requests", func(t *testing.T) {
		app := newTestApplication(t)
		mockDir := app.store.Directory.(*storemock.MockDirectoryStore)
		mockDir.On("GetStatus", mock.Anything, "admin-1").Return(&store.DirectoryStatus{PendingRequests: 2}, nil).Once()

		req, _ := http.NewRequest(http.MethodGet, "/", nil)
		rr := executeRequest(setUserContext(req, newAdminUser()), http.HandlerFunc(app.getDirectoryStatusHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct{ Data DirectoryStatusResponse }
		require.NoError(t, json.NewDecoder(rr.Body).Decode(&body))
		assert.Equal(t, DirectoryStatusResponse{Access: true, PendingRequests: 2}, body.Data)
	})

	t.Run("hackers get their membership and request count", func(t *testing.T) {
		app := newTestApplication(t)
		mockDir := app.store.Directory.(*storemock.MockDirectoryStore)
		mockDir.On("GetStatus", mock.Anything, "user-1").Return(&store.DirectoryStatus{Member: true, PendingRequests: 3}, nil).Once()

		req, _ := http.NewRequest(http.MethodGet, "/", nil)
		rr := executeRequest(setUserContext(req, newTestUser()), http.HandlerFunc(app.getDirectoryStatusHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct{ Data DirectoryStatusResponse }
		require.NoError(t, json.NewDecoder(rr.Body).Decode(&body))
		assert.Equal(t, DirectoryStatusResponse{Access: true, PendingRequests: 3}, body.Data)
		mockDir.AssertExpectations(t)
	})
}

func TestListDirectory(t *testing.T) {
	app := newTestApplication(t)
	mockDir := app.store.Directory.(*storemock.MockDirectoryStore)
	memberOf(mockDir, "user-1")
	listsPage(mockDir, "user-1", false, store.DirectoryFilter{
		Query:     "rust",
		Interests: []string{"AI/ML", "Web"},
		Paces:     []string{"no_sleep"},
		Teammates: []int{0, 2},
		Roles:     []string{"hacker"},
		Companies: []string{"Acme, Inc."},
		Tab:       "requests",
		Seed:      "abc",
		Limit:     25,
		Offset:    49,
	}, []store.DirectoryMember{
		{UserID: "user-2", PhotoPath: strPtr("profile-photos/user-2/abc.jpg")},
		{UserID: "user-3", ProfilePictureURL: strPtr("https://google/pic")},
		{UserID: "user-4"},
	}, 83)

	req, _ := http.NewRequest(http.MethodGet, "/?offset=49&limit=25&seed=abc&q=rust&tab=requests&role=hacker"+
		"&company=Acme%2C+Inc.&pace=no_sleep&teammates=0&teammates=2&interest=AI%2FML&interest=Web", nil)
	rr := executeRequest(setUserContext(req, newTestUser()), directoryRouter(app))
	checkResponseCode(t, http.StatusOK, rr.Code)

	var body struct{ Data DirectoryListResponse }
	require.NoError(t, json.NewDecoder(rr.Body).Decode(&body))
	require.Len(t, body.Data.Members, 3)
	assert.Equal(t, 83, body.Data.Total)
	assert.Equal(t, 25, body.Data.PageSize)
	assert.Equal(t, 84, body.Data.Listed)
	require.NotNil(t, body.Data.Me)
	assert.Equal(t, "user-1", body.Data.Me.UserID)
	require.NotNil(t, body.Data.Members[0].PhotoURL)
	assert.True(t, strings.HasPrefix(*body.Data.Members[0].PhotoURL, "/v1/directory/user-2/photo?v="))
	assert.Equal(t, *body.Data.Members[0].PhotoURL+"&size=thumb", *body.Data.Members[0].PhotoThumbURL)
	assert.Equal(t, "https://google/pic", *body.Data.Members[1].PhotoURL)
	assert.Equal(t, "https://google/pic", *body.Data.Members[1].PhotoThumbURL)
	assert.Nil(t, body.Data.Members[2].PhotoURL)
	assert.Nil(t, body.Data.Members[2].PhotoThumbURL)
	assert.NotContains(t, rr.Body.String(), "profile-photos/", "the object path stays server-side")
	mockDir.AssertExpectations(t)
}

func TestListDirectoryBoothVisitors(t *testing.T) {
	app := newTestApplication(t)
	mockDir := app.store.Directory.(*storemock.MockDirectoryStore)
	mockDir.On("GetStatus", mock.Anything, "sponsor-1").Return(&store.DirectoryStatus{}, nil).Once()
	activeSponsor(app, 2) // the middleware, then the booth lookup
	listsPage(mockDir, "sponsor-1", false, store.DirectoryFilter{
		Tab: "booth", BoothSponsorID: "acme", Limit: directoryPageSize,
	}, []store.DirectoryMember{{UserID: "user-2"}}, 1)

	req, _ := http.NewRequest(http.MethodGet, "/?tab=booth", nil)
	rr := executeRequest(setUserContext(req, newSponsorUser()), directoryRouter(app))
	checkResponseCode(t, http.StatusOK, rr.Code)
	mockDir.AssertExpectations(t)
}

func TestDirectoryPhotoThumbRedirect(t *testing.T) {
	app := newTestApplication(t)
	mockDir := app.store.Directory.(*storemock.MockDirectoryStore)
	mockGCS := app.gcsClient.(*gcs.MockClient)
	memberOf(mockDir, "user-1")
	mockDir.On("GetMember", mock.Anything, "user-1", "user-2").
		Return(&store.DirectoryMember{UserID: "user-2", PhotoPath: strPtr(testPhotoPath)}, nil).Once()
	mockGCS.On("ObjectExists", mock.Anything, photoThumbPath(testPhotoPath)).Return(true, nil).Once()
	mockGCS.On("GenerateImageDownloadURL", mock.Anything, photoThumbPath(testPhotoPath)).
		Return("https://signed/thumb", nil).Once()

	req, _ := http.NewRequest(http.MethodGet, "/user-2/photo?v=abc&size=thumb", nil)
	rr := executeRequest(setUserContext(req, newTestUser()), directoryRouter(app))

	checkResponseCode(t, http.StatusFound, rr.Code)
	assert.Equal(t, "https://signed/thumb", rr.Header().Get("Location"))
	assert.Equal(t, photoRedirectCacheControl, rr.Header().Get("Cache-Control"))
	mockGCS.AssertExpectations(t)
}

func TestListDirectoryRejectsBadFilters(t *testing.T) {
	for name, query := range map[string]string{
		"unknown tab":          "tab=blocked",
		"booth for a hacker":   "tab=booth",
		"negative offset":      "offset=-1",
		"non-numeric offset":   "offset=two",
		"zero limit":           "limit=0",
		"limit over the max":   "limit=61",
		"teammates out of 0-3": "teammates=4",
		"long search":          "q=" + strings.Repeat("a", 101),
	} {
		t.Run(name, func(t *testing.T) {
			app := newTestApplication(t)
			mockDir := app.store.Directory.(*storemock.MockDirectoryStore)
			memberOf(mockDir, "user-1")

			req, _ := http.NewRequest(http.MethodGet, "/?"+query, nil)
			rr := executeRequest(setUserContext(req, newTestUser()), directoryRouter(app))
			checkResponseCode(t, http.StatusBadRequest, rr.Code)
			mockDir.AssertNotCalled(t, "ListMembers", mock.Anything, mock.Anything, mock.Anything, mock.Anything)
		})
	}
}

func TestUpdateMyDirectoryProfile(t *testing.T) {
	put := func(app *application, payload string) int {
		req, _ := http.NewRequest(http.MethodPut, "/me", strings.NewReader(payload))
		req.Header.Set("Content-Type", "application/json")
		return executeRequest(setUserContext(req, newTestUser()), directoryRouter(app)).Code
	}

	invalid := map[string]string{
		"missing display name":      `{"display_name":"  "}`,
		"four skills":               `{"display_name":"Ana","skills":["a","b","c","d"]}`,
		"six interests":             `{"display_name":"Ana","interests":["a","b","c","d","e","f"]}`,
		"unknown contact type":      `{"display_name":"Ana","contacts":[{"type":"github","value":"ana"}]}`,
		"unknown pace":              `{"display_name":"Ana","pace":"sprint"}`,
		"four teammates wanted":     `{"display_name":"Ana","teammates_wanted":4}`,
		"answer without a question": `{"display_name":"Ana","icebreaker_answer":"tacos"}`,
	}
	for name, payload := range invalid {
		t.Run("400 for "+name, func(t *testing.T) {
			app := newTestApplication(t)
			mockDir := app.store.Directory.(*storemock.MockDirectoryStore)
			memberOf(mockDir, "user-1")

			checkResponseCode(t, http.StatusBadRequest, put(app, payload))
			mockDir.AssertNotCalled(t, "UpsertProfile", mock.Anything, mock.Anything, mock.Anything, mock.Anything, mock.Anything)
		})
	}

	t.Run("400 when Discord comes from the RSVP", func(t *testing.T) {
		app := newTestApplication(t)
		mockDir := app.store.Directory.(*storemock.MockDirectoryStore)
		memberOf(mockDir, "user-1")
		mockDir.On("GetSelf", mock.Anything, "user-1").Return(&store.DirectorySelf{DiscordLocked: true}, nil).Once()

		checkResponseCode(t, http.StatusBadRequest, put(app, `{"display_name":"Ana","discord_username":"ana#1"}`))
		mockDir.AssertExpectations(t)
	})

	t.Run("saves a trimmed profile and drops blank contacts", func(t *testing.T) {
		app := newTestApplication(t)
		mockDir := app.store.Directory.(*storemock.MockDirectoryStore)
		memberOf(mockDir, "user-1")
		mockDir.On("UpsertProfile", mock.Anything, "user-1", mock.MatchedBy(func(p *store.DirectoryProfile) bool {
			return *p.DisplayName == "Ana" && p.Pronouns == nil &&
				p.TeammatesWanted != nil && *p.TeammatesWanted == 0 &&
				assert.ObjectsAreEqual([]string{"Go", "React"}, p.Skills) &&
				len(p.Contacts) == 1 && p.Contacts[0].Label == "" && p.Contacts[0].Value == "555-0100" &&
				p.Title == nil
		}), (*string)(nil), (*string)(nil)).Return(nil).Once()
		mockDir.On("GetMember", mock.Anything, "user-1", "user-1").Return(&store.DirectoryMember{UserID: "user-1"}, nil).Once()
		mockDir.On("GetSelf", mock.Anything, "user-1").Return(&store.DirectorySelf{}, nil).Once()

		code := put(app, `{"display_name":" Ana ","title":"Hacker","skills":["Go"," ","React "],"teammates_wanted":0,
			"contacts":[{"type":"phone","label":"ignored","value":" 555-0100 "},{"type":"linkedin","value":"  "}]}`)
		checkResponseCode(t, http.StatusOK, code)
		mockDir.AssertExpectations(t)
	})

	t.Run("a sponsor's save records their company and drops hacker-only fields", func(t *testing.T) {
		app := newTestApplication(t)
		mockDir := app.store.Directory.(*storemock.MockDirectoryStore)
		mockDir.On("GetStatus", mock.Anything, "sponsor-1").Return(&store.DirectoryStatus{}, nil).Once()
		activeSponsor(app, 2)
		mockDir.On("UpsertProfile", mock.Anything, "sponsor-1", mock.MatchedBy(func(p *store.DirectoryProfile) bool {
			return *p.Title == "Recruiter" && p.Pace == nil && p.TeammatesWanted == nil
		}), (*string)(nil), strPtr("acme")).Return(nil).Once()
		mockDir.On("GetMember", mock.Anything, "sponsor-1", "sponsor-1").Return(&store.DirectoryMember{UserID: "sponsor-1"}, nil).Once()
		mockDir.On("GetSelf", mock.Anything, "sponsor-1").Return(&store.DirectorySelf{}, nil).Once()

		req, _ := http.NewRequest(http.MethodPut, "/me", strings.NewReader(`{"display_name":"Rae","title":" Recruiter ","pace":"steady","teammates_wanted":2}`))
		req.Header.Set("Content-Type", "application/json")
		rr := executeRequest(setUserContext(req, newSponsorUser()), directoryRouter(app))
		checkResponseCode(t, http.StatusOK, rr.Code)
		mockDir.AssertExpectations(t)
	})
}

func TestConnectDirectory(t *testing.T) {
	ready := &store.DirectoryMember{UserID: "user-1", DisplayName: strPtr("Ana"), PhotoPath: strPtr("p.jpg")}
	connect := func(app *application, target string) int {
		req, _ := http.NewRequest(http.MethodPost, "/"+target+"/connect", strings.NewReader(`{"note":"team up?"}`))
		req.Header.Set("Content-Type", "application/json")
		return executeRequest(setUserContext(req, newTestUser()), directoryRouter(app)).Code
	}

	t.Run("400 for yourself", func(t *testing.T) {
		app := newTestApplication(t)
		memberOf(app.store.Directory.(*storemock.MockDirectoryStore), "user-1")
		checkResponseCode(t, http.StatusBadRequest, connect(app, "user-1"))
	})

	t.Run("400 without a photo", func(t *testing.T) {
		app := newTestApplication(t)
		mockDir := app.store.Directory.(*storemock.MockDirectoryStore)
		memberOf(mockDir, "user-1")
		mockDir.On("GetMember", mock.Anything, "user-1", "user-1").Return(&store.DirectoryMember{UserID: "user-1", DisplayName: strPtr("Ana")}, nil).Once()

		checkResponseCode(t, http.StatusBadRequest, connect(app, "user-2"))
		mockDir.AssertNotCalled(t, "Connect", mock.Anything, mock.Anything, mock.Anything, mock.Anything, mock.Anything)
	})

	t.Run("403 while your own card is hidden", func(t *testing.T) {
		app := newTestApplication(t)
		mockDir := app.store.Directory.(*storemock.MockDirectoryStore)
		memberOf(mockDir, "user-1")
		hiddenMe := *ready
		hiddenMe.HiddenBySelf = true
		mockDir.On("GetMember", mock.Anything, "user-1", "user-1").Return(&hiddenMe, nil).Once()

		checkResponseCode(t, http.StatusForbidden, connect(app, "user-2"))
		mockDir.AssertNotCalled(t, "Connect", mock.Anything, mock.Anything, mock.Anything, mock.Anything, mock.Anything)
	})

	t.Run("404 for a member who hid themselves", func(t *testing.T) {
		app := newTestApplication(t)
		mockDir := app.store.Directory.(*storemock.MockDirectoryStore)
		memberOf(mockDir, "user-1")
		mockDir.On("GetMember", mock.Anything, "user-1", "user-1").Return(ready, nil).Once()
		mockDir.On("GetMember", mock.Anything, "user-1", "user-2").Return(&store.DirectoryMember{UserID: "user-2", DirectoryProfile: store.DirectoryProfile{HiddenBySelf: true}}, nil).Once()

		checkResponseCode(t, http.StatusNotFound, connect(app, "user-2"))
		mockDir.AssertExpectations(t)
	})

	t.Run("404 for a hidden member", func(t *testing.T) {
		app := newTestApplication(t)
		mockDir := app.store.Directory.(*storemock.MockDirectoryStore)
		memberOf(mockDir, "user-1")
		mockDir.On("GetMember", mock.Anything, "user-1", "user-1").Return(ready, nil).Once()
		mockDir.On("GetMember", mock.Anything, "user-1", "user-2").Return(&store.DirectoryMember{UserID: "user-2", Hidden: true}, nil).Once()

		checkResponseCode(t, http.StatusNotFound, connect(app, "user-2"))
		mockDir.AssertExpectations(t)
	})

	t.Run("409 at the pending request cap", func(t *testing.T) {
		app := newTestApplication(t)
		mockDir := app.store.Directory.(*storemock.MockDirectoryStore)
		memberOf(mockDir, "user-1")
		mockDir.On("GetMember", mock.Anything, "user-1", "user-1").Return(ready, nil).Once()
		mockDir.On("GetMember", mock.Anything, "user-1", "user-2").Return(&store.DirectoryMember{UserID: "user-2"}, nil).Once()
		mockDir.On("Connect", mock.Anything, "user-1", "user-2", strPtr("team up?"), directoryMaxPendingRequests).
			Return(store.ConnectUnchanged, store.ErrDirectoryRequestLimit).Once()

		checkResponseCode(t, http.StatusConflict, connect(app, "user-2"))
		mockDir.AssertExpectations(t)
	})

	t.Run("a new request notifies the other member", func(t *testing.T) {
		app := newTestApplication(t)
		mockDir := app.store.Directory.(*storemock.MockDirectoryStore)
		mockNotifs := app.store.UserNotifications.(*storemock.MockUserNotificationsStore)
		memberOf(mockDir, "user-1")
		mockDir.On("GetMember", mock.Anything, "user-1", "user-1").Return(ready, nil).Once()
		mockDir.On("GetMember", mock.Anything, "user-1", "user-2").Return(hackerMember("user-2"), nil).Twice()
		mockDir.On("Connect", mock.Anything, "user-1", "user-2", strPtr("team up?"), directoryMaxPendingRequests).
			Return(store.ConnectCreated, nil).Once()
		mockNotifs.On("Create", mock.Anything, mock.MatchedBy(func(n *store.UserNotification) bool {
			return n.UserID == "user-2" && strings.Contains(n.Body, "Ana")
		})).Return(nil).Once()

		checkResponseCode(t, http.StatusOK, connect(app, "user-2"))
		mockDir.AssertExpectations(t)
		mockNotifs.AssertExpectations(t)
	})

	t.Run("a sponsor is notified in their own portal", func(t *testing.T) {
		app := newTestApplication(t)
		mockDir := app.store.Directory.(*storemock.MockDirectoryStore)
		mockNotifs := app.store.UserNotifications.(*storemock.MockUserNotificationsStore)
		memberOf(mockDir, "user-1")
		mockDir.On("GetMember", mock.Anything, "user-1", "user-1").Return(ready, nil).Once()
		mockDir.On("GetMember", mock.Anything, "user-1", "sponsor-1").Return(&store.DirectoryMember{UserID: "sponsor-1", Role: store.DirectoryRoleSponsor}, nil).Twice()
		mockDir.On("Connect", mock.Anything, "user-1", "sponsor-1", strPtr("team up?"), directoryMaxPendingRequests).
			Return(store.ConnectCreated, nil).Once()
		mockNotifs.On("Create", mock.Anything, mock.MatchedBy(func(n *store.UserNotification) bool {
			return n.UserID == "sponsor-1" && *n.URL == "/sponsor/directory?tab=requests"
		})).Return(nil).Once()

		checkResponseCode(t, http.StatusOK, connect(app, "sponsor-1"))
		mockNotifs.AssertExpectations(t)
	})

	t.Run("a repeat request is silent", func(t *testing.T) {
		app := newTestApplication(t)
		mockDir := app.store.Directory.(*storemock.MockDirectoryStore)
		mockNotifs := app.store.UserNotifications.(*storemock.MockUserNotificationsStore)
		memberOf(mockDir, "user-1")
		mockDir.On("GetMember", mock.Anything, "user-1", "user-1").Return(ready, nil).Once()
		mockDir.On("GetMember", mock.Anything, "user-1", "user-2").Return(hackerMember("user-2"), nil).Twice()
		mockDir.On("Connect", mock.Anything, "user-1", "user-2", strPtr("team up?"), directoryMaxPendingRequests).
			Return(store.ConnectUnchanged, nil).Once()

		checkResponseCode(t, http.StatusOK, connect(app, "user-2"))
		mockNotifs.AssertNotCalled(t, "Create", mock.Anything, mock.Anything)
	})
}

func TestAcceptDirectoryConnection(t *testing.T) {
	accept := func(app *application) int {
		req, _ := http.NewRequest(http.MethodPost, "/connections/conn-1/accept", nil)
		return executeRequest(setUserContext(req, newTestUser()), directoryRouter(app)).Code
	}

	t.Run("404 when the request isn't pending for the caller", func(t *testing.T) {
		app := newTestApplication(t)
		mockDir := app.store.Directory.(*storemock.MockDirectoryStore)
		memberOf(mockDir, "user-1")
		mockDir.On("RespondToConnection", mock.Anything, "conn-1", "user-1", true).Return("", store.ErrNotFound).Once()

		checkResponseCode(t, http.StatusNotFound, accept(app))
	})

	t.Run("notifies the requester and returns their revealed card", func(t *testing.T) {
		app := newTestApplication(t)
		mockDir := app.store.Directory.(*storemock.MockDirectoryStore)
		mockNotifs := app.store.UserNotifications.(*storemock.MockUserNotificationsStore)
		memberOf(mockDir, "user-1")
		mockDir.On("RespondToConnection", mock.Anything, "conn-1", "user-1", true).Return("user-2", nil).Once()
		mockDir.On("GetMember", mock.Anything, "user-1", "user-1").Return(&store.DirectoryMember{UserID: "user-1", DisplayName: strPtr("Ana")}, nil).Once()
		bo := hackerMember("user-2")
		bo.Discord = strPtr("bo")
		mockDir.On("GetMember", mock.Anything, "user-1", "user-2").Return(bo, nil).Once()
		mockNotifs.On("Create", mock.Anything, mock.MatchedBy(func(n *store.UserNotification) bool {
			return n.UserID == "user-2" && n.Title == "Request accepted" && *n.URL == "/app/directory?user=user-1"
		})).Return(nil).Once()

		req, _ := http.NewRequest(http.MethodPost, "/connections/conn-1/accept", nil)
		rr := executeRequest(setUserContext(req, newTestUser()), directoryRouter(app))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct{ Data DirectoryMemberResponse }
		require.NoError(t, json.NewDecoder(rr.Body).Decode(&body))
		assert.Equal(t, "bo", *body.Data.Discord)
		mockDir.AssertExpectations(t)
		mockNotifs.AssertExpectations(t)
	})
}

func TestAcceptDirectoryConnectionNotifiesOrganizer(t *testing.T) {
	app := newTestApplication(t)
	mockDir := app.store.Directory.(*storemock.MockDirectoryStore)
	mockNotifs := app.store.UserNotifications.(*storemock.MockUserNotificationsStore)
	memberOf(mockDir, "user-1")
	mockDir.On("RespondToConnection", mock.Anything, "conn-1", "user-1", true).Return("org-1", nil).Once()
	mockDir.On("GetMember", mock.Anything, "user-1", "user-1").Return(&store.DirectoryMember{UserID: "user-1", DisplayName: strPtr("Ana")}, nil).Once()
	mockDir.On("GetMember", mock.Anything, "user-1", "org-1").Return(&store.DirectoryMember{UserID: "org-1", Role: store.DirectoryRoleOrganizer}, nil).Once()
	mockNotifs.On("Create", mock.Anything, mock.MatchedBy(func(n *store.UserNotification) bool {
		return n.UserID == "org-1" && strings.Contains(n.Body, "Ana accepted") && *n.URL == "/app/directory?user=user-1"
	})).Return(nil).Once()

	req, _ := http.NewRequest(http.MethodPost, "/connections/conn-1/accept", nil)
	checkResponseCode(t, http.StatusOK, executeRequest(setUserContext(req, newTestUser()), directoryRouter(app)).Code)
	mockNotifs.AssertExpectations(t)
}

func TestSetDirectoryHidden(t *testing.T) {
	hide := func(app *application, target string) int {
		req, _ := http.NewRequest(http.MethodPut, "/"+target+"/hidden", strings.NewReader(`{"hidden":true}`))
		req.Header.Set("Content-Type", "application/json")
		return executeRequest(setUserContext(req, newAdminUser()), directoryRouter(app)).Code
	}

	t.Run("hides a hacker", func(t *testing.T) {
		app := newTestApplication(t)
		mockDir := app.store.Directory.(*storemock.MockDirectoryStore)
		mockDir.On("GetStatus", mock.Anything, "admin-1").Return(&store.DirectoryStatus{}, nil).Once()
		mockDir.On("GetMember", mock.Anything, "admin-1", "user-2").Return(hackerMember("user-2"), nil).Once()
		mockDir.On("SetHidden", mock.Anything, "user-2", true).Return(nil).Once()

		checkResponseCode(t, http.StatusNoContent, hide(app, "user-2"))
		mockDir.AssertExpectations(t)
	})

	t.Run("403 for another organizer", func(t *testing.T) {
		app := newTestApplication(t)
		mockDir := app.store.Directory.(*storemock.MockDirectoryStore)
		mockDir.On("GetStatus", mock.Anything, "admin-1").Return(&store.DirectoryStatus{}, nil).Once()
		mockDir.On("GetMember", mock.Anything, "admin-1", "admin-2").Return(&store.DirectoryMember{UserID: "admin-2", Role: store.DirectoryRoleOrganizer}, nil).Once()

		checkResponseCode(t, http.StatusForbidden, hide(app, "admin-2"))
		mockDir.AssertNotCalled(t, "SetHidden", mock.Anything, mock.Anything, mock.Anything)
	})
}

func TestSetMyDirectoryHidden(t *testing.T) {
	app := newTestApplication(t)
	mockDir := app.store.Directory.(*storemock.MockDirectoryStore)
	memberOf(mockDir, "user-1")
	mockDir.On("SetHiddenBySelf", mock.Anything, "user-1", true).Return(nil).Once()
	mockDir.On("GetMember", mock.Anything, "user-1", "user-1").Return(&store.DirectoryMember{UserID: "user-1", DirectoryProfile: store.DirectoryProfile{HiddenBySelf: true}}, nil).Once()
	mockDir.On("GetSelf", mock.Anything, "user-1").Return(&store.DirectorySelf{}, nil).Once()

	req, _ := http.NewRequest(http.MethodPut, "/me/hidden", strings.NewReader(`{"hidden":true}`))
	req.Header.Set("Content-Type", "application/json")
	rr := executeRequest(setUserContext(req, newTestUser()), directoryRouter(app))
	checkResponseCode(t, http.StatusOK, rr.Code)

	var body struct{ Data DirectoryMeResponse }
	require.NoError(t, json.NewDecoder(rr.Body).Decode(&body))
	assert.True(t, body.Data.Member.HiddenBySelf)
	mockDir.AssertExpectations(t)
}
