package main

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/hackutd/harp/internal/mailer"
	"github.com/hackutd/harp/internal/store"
	"github.com/hackutd/harp/internal/store/storemock"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

const sponsorID = "99999999-9999-9999-9999-999999999999"

func codesRouter(app *application) chi.Router {
	r := chi.NewRouter()
	r.Get("/codes", app.getCodesHandler)
	r.Post("/codes/{sponsorID}/claim", app.claimCodeHandler)
	r.Post("/codes/{sponsorID}/requests", app.requestCodeHandler)
	r.Post("/admin/code-requests/{requestID}/{action}", app.decideCodeRequestHandler)
	r.Post("/superadmin/code-pools/{sponsorID}/codes", app.importCodesHandler)
	return r
}

// codeHacker is user-1 with checkedIn as their check-in state.
func codeHacker(app *application, checkedIn bool) {
	app.store.Hardware.(*storemock.MockHardwareStore).On("Eligibility", mock.Anything, "user-1").
		Return(store.HardwareEligibility{Member: true, CheckedIn: checkedIn}, nil).Once()
}

// codesOpen sets whether a super admin has opened sponsor codes.
func codesOpen(app *application, open bool) {
	app.store.Settings.(*storemock.MockSettingsStore).On("GetCodesEnabled", mock.Anything).Return(open, nil).Once()
}

func TestGetCodes(t *testing.T) {
	t.Run("nothing before check-in", func(t *testing.T) {
		app := newTestApplication(t)
		codeHacker(app, false)

		rr := executeRequest(hardwareRequest(t, newTestUser(), http.MethodGet, "/codes", nil), codesRouter(app))
		checkResponseCode(t, http.StatusOK, rr.Code)
		var body struct {
			Data CodesResponse `json:"data"`
		}
		require.NoError(t, json.Unmarshal(rr.Body.Bytes(), &body))
		assert.Empty(t, body.Data.Pools)
		assert.False(t, body.Data.CheckedIn)
	})

	t.Run("super admins preview every card without a check-in", func(t *testing.T) {
		app := newTestApplication(t)
		codesOpen(app, false)
		codes := app.store.Codes.(*storemock.MockCodesStore)
		app.store.Teams.(*storemock.MockTeamsStore).On("GetForUser", mock.Anything, "superadmin-1").Return(nil, store.ErrNotFound).Once()
		codes.On("ListPools", mock.Anything).Return([]store.CodePool{{SponsorID: "lovable", SponsorName: "Lovable", Total: 3}}, nil).Once()
		codes.On("HeldCodes", mock.Anything, "superadmin-1", (*string)(nil)).Return(map[string]string{}, nil).Once()
		codes.On("LatestRequests", mock.Anything, "superadmin-1", (*string)(nil)).Return(map[string]store.CodeRequest{}, nil).Once()

		rr := executeRequest(hardwareRequest(t, newSuperAdminUser(), http.MethodGet, "/codes", nil), codesRouter(app))
		checkResponseCode(t, http.StatusOK, rr.Code)
		var body struct {
			Data CodesResponse `json:"data"`
		}
		require.NoError(t, json.Unmarshal(rr.Body.Bytes(), &body))
		assert.True(t, body.Data.Preview)
		assert.False(t, body.Data.Open)
		require.Len(t, body.Data.Pools, 1)
		assert.True(t, body.Data.Pools[0].Available)
	})

	t.Run("sponsors are refused", func(t *testing.T) {
		app := newTestApplication(t)
		sponsor := newTestUser()
		sponsor.Role = store.RoleSponsor
		rr := executeRequest(hardwareRequest(t, sponsor, http.MethodGet, "/codes", nil), codesRouter(app))
		checkResponseCode(t, http.StatusForbidden, rr.Code)
	})

	t.Run("shows the team's code and the form, never another pool's schema", func(t *testing.T) {
		app := newTestApplication(t)
		codeHacker(app, true)
		codesOpen(app, true)
		codes := app.store.Codes.(*storemock.MockCodesStore)
		team := "team-1"
		app.store.Teams.(*storemock.MockTeamsStore).On("GetForUser", mock.Anything, "user-1").Return(testTeam(team, "user-1"), nil).Once()
		codes.On("ListPools", mock.Anything).Return([]store.CodePool{
			{SponsorID: "lovable", SponsorName: "Lovable", Total: 2, Claimed: 2,
				RequestSchema: []store.ApplicationSchemaField{{ID: "x", Type: "text", Label: "X"}}},
			{SponsorID: sponsorID, SponsorName: "NVIDIA", PerTeam: true, NeedsApproval: true, Total: 5,
				RequestSchema: []store.ApplicationSchemaField{{ID: "idea", Type: "text", Label: "Idea"}}},
		}, nil).Once()
		codes.On("HeldCodes", mock.Anything, "user-1", &team).Return(map[string]string{sponsorID: "NV-1"}, nil).Once()
		codes.On("LatestRequests", mock.Anything, "user-1", &team).Return(map[string]store.CodeRequest{}, nil).Once()

		rr := executeRequest(hardwareRequest(t, newTestUser(), http.MethodGet, "/codes", nil), codesRouter(app))
		checkResponseCode(t, http.StatusOK, rr.Code)
		var body struct {
			Data CodesResponse `json:"data"`
		}
		require.NoError(t, json.Unmarshal(rr.Body.Bytes(), &body))
		assert.True(t, body.Data.Open)
		require.Len(t, body.Data.Pools, 2)
		lovable, nvidia := body.Data.Pools[0], body.Data.Pools[1]
		assert.False(t, lovable.Available)
		assert.Empty(t, lovable.Schema, "an instant pool has no form")
		assert.Nil(t, lovable.Code)
		require.NotNil(t, nvidia.Code)
		assert.Equal(t, "NV-1", *nvidia.Code)
		assert.Len(t, nvidia.Schema, 1)
	})
}

func TestClaimCode(t *testing.T) {
	claim := func(app *application) int {
		req := hardwareRequest(t, newTestUser(), http.MethodPost, "/codes/"+sponsorID+"/claim", nil)
		return executeRequest(req, codesRouter(app)).Code
	}

	t.Run("refused before check-in", func(t *testing.T) {
		app := newTestApplication(t)
		codeHacker(app, false)
		checkResponseCode(t, http.StatusForbidden, claim(app))
	})

	t.Run("super admin previews cannot claim or request", func(t *testing.T) {
		for _, action := range []string{"claim", "requests"} {
			t.Run(action, func(t *testing.T) {
				app := newTestApplication(t)
				req := hardwareRequest(t, newSuperAdminUser(), http.MethodPost, "/codes/"+sponsorID+"/"+action, nil)
				checkResponseCode(t, http.StatusForbidden, executeRequest(req, codesRouter(app)).Code)
				app.store.Codes.(*storemock.MockCodesStore).AssertNotCalled(t, "GetPool", mock.Anything, mock.Anything)
				app.store.Codes.(*storemock.MockCodesStore).AssertNotCalled(t, "Claim", mock.Anything, mock.Anything, mock.Anything)
			})
		}
	})

	t.Run("refused until codes open", func(t *testing.T) {
		for _, action := range []string{"claim", "requests"} {
			t.Run(action, func(t *testing.T) {
				app := newTestApplication(t)
				codeHacker(app, true)
				codesOpen(app, false)
				req := hardwareRequest(t, newTestUser(), http.MethodPost, "/codes/"+sponsorID+"/"+action, nil)
				rr := executeRequest(req, codesRouter(app))
				checkResponseCode(t, http.StatusForbidden, rr.Code)
				assert.Contains(t, rr.Body.String(), "available when hacking starts")
				app.store.Codes.(*storemock.MockCodesStore).AssertNotCalled(t, "GetPool", mock.Anything, mock.Anything)
			})
		}
	})

	t.Run("a pool that needs approval can't be claimed", func(t *testing.T) {
		app := newTestApplication(t)
		codeHacker(app, true)
		codesOpen(app, true)
		app.store.Codes.(*storemock.MockCodesStore).On("GetPool", mock.Anything, sponsorID).
			Return(&store.CodePool{SponsorID: sponsorID, NeedsApproval: true}, nil).Once()
		checkResponseCode(t, http.StatusBadRequest, claim(app))
	})

	t.Run("an empty pool is a conflict", func(t *testing.T) {
		app := newTestApplication(t)
		codeHacker(app, true)
		codesOpen(app, true)
		codes := app.store.Codes.(*storemock.MockCodesStore)
		user := "user-1"
		codes.On("GetPool", mock.Anything, sponsorID).Return(&store.CodePool{SponsorID: sponsorID}, nil).Once()
		codes.On("Claim", mock.Anything, sponsorID, store.CodeOwner{UserID: &user}).Return("", store.ErrCodesExhausted).Once()

		checkResponseCode(t, http.StatusConflict, claim(app))
	})
}

func TestRequestCode(t *testing.T) {
	request := func(app *application, answers string) int {
		req := hardwareRequest(t, newTestUser(), http.MethodPost, "/codes/"+sponsorID+"/requests",
			CodeRequestPayload{Responses: json.RawMessage(answers)})
		return executeRequest(req, codesRouter(app)).Code
	}
	pool := &store.CodePool{SponsorID: sponsorID, SponsorName: "NVIDIA", PerTeam: true, NeedsApproval: true,
		RequestSchema: []store.ApplicationSchemaField{{ID: "idea", Type: "text", Label: "Idea", Required: true}}}

	t.Run("required answers are enforced", func(t *testing.T) {
		app := newTestApplication(t)
		codeHacker(app, true)
		codesOpen(app, true)
		app.store.Codes.(*storemock.MockCodesStore).On("GetPool", mock.Anything, sponsorID).Return(pool, nil).Once()
		checkResponseCode(t, http.StatusBadRequest, request(app, `{}`))
	})

	t.Run("sends it for the whole team, the caller first", func(t *testing.T) {
		app := newTestApplication(t)
		codeHacker(app, true)
		app.store.Settings.(*storemock.MockSettingsStore).On("GetCodesEnabled", mock.Anything).Return(true, nil).Twice()
		codes := app.store.Codes.(*storemock.MockCodesStore)
		teams := app.store.Teams.(*storemock.MockTeamsStore)
		team := "team-1"
		codes.On("GetPool", mock.Anything, sponsorID).Return(pool, nil).Once()
		teams.On("GetForUser", mock.Anything, "user-1").Return(testTeam(team, "user-2", "user-1"), nil).Twice()
		codes.On("CreateRequest", mock.Anything, sponsorID, "user-1", &team, []string{"user-1", "user-2"}, mock.Anything).
			Return(&store.CodeRequest{ID: "req-1"}, nil).Once()
		codes.On("ListPools", mock.Anything).Return([]store.CodePool{*pool}, nil).Once()
		codes.On("HeldCodes", mock.Anything, "user-1", &team).Return(map[string]string{}, nil).Once()
		codes.On("LatestRequests", mock.Anything, "user-1", &team).Return(map[string]store.CodeRequest{
			sponsorID: {ID: "req-1", Status: store.CodeRequestPending},
		}, nil).Once()

		checkResponseCode(t, http.StatusCreated, request(app, `{"idea":"a GPU thing"}`))
		codes.AssertExpectations(t)
	})
}

func TestDecideCodeRequest(t *testing.T) {
	code, team := "NV-1", "Duo"
	ada := "Ada"
	approved := &store.CodeRequest{
		ID: "req-1", SponsorID: sponsorID, SponsorName: "NVIDIA", Status: store.CodeRequestApproved,
		Code: &code, TeamName: &team,
		Members: []store.HardwareRequestMember{
			{UserID: "user-1", Email: "ada@test.com", FirstName: &ada},
			{UserID: "user-2", Email: "bo@test.com"},
		},
	}
	decide := func(app *application, user *store.User, action string) *http.Response {
		req := hardwareRequest(t, user, http.MethodPost, "/admin/code-requests/req-1/"+action, CodeDecisionPayload{Note: " enjoy "})
		return executeRequest(req, codesRouter(app)).Result()
	}

	t.Run("approving emails everyone the code, but admins never see it", func(t *testing.T) {
		app := newTestApplication(t)
		codes := app.store.Codes.(*storemock.MockCodesStore)
		mail := app.mailer.(*mailer.MockClient)
		notifs := app.store.UserNotifications.(*storemock.MockUserNotificationsStore)
		codes.On("ApproveRequest", mock.Anything, "req-1", "admin-1", "enjoy").Return(approved, nil).Once()
		codes.On("GetPool", mock.Anything, sponsorID).Return(&store.CodePool{LinkURL: "https://nvidia.example/redeem"}, nil).Once()
		notifs.On("Create", mock.Anything, mock.MatchedBy(func(n *store.UserNotification) bool {
			return n.Title == "Your NVIDIA code is here" && *n.URL == codesURL
		})).Return(nil).Twice()
		wantData := mailer.TemplateData{Sponsor: "NVIDIA", Code: "NV-1", TeamName: "Duo", CodeLink: "https://nvidia.example/redeem"}
		mail.On("SendKeyEmail", "ada@test.com", "Ada", mailer.KeyCodeApproved, wantData).Return(nil).Once()
		mail.On("SendKeyEmail", "bo@test.com", "", mailer.KeyCodeApproved, wantData).Return(nil).Once()

		res := decide(app, newAdminUser(), "approve")
		app.backgroundJobs.Wait()
		assert.Equal(t, http.StatusOK, res.StatusCode)
		var body struct {
			Data CodeRequestResponse `json:"data"`
		}
		require.NoError(t, json.NewDecoder(res.Body).Decode(&body))
		assert.Nil(t, body.Data.Request.Code)
		mail.AssertExpectations(t)
		notifs.AssertExpectations(t)
	})

	t.Run("super admins see the code", func(t *testing.T) {
		app := newTestApplication(t)
		app.store.Codes.(*storemock.MockCodesStore).On("ApproveRequest", mock.Anything, "req-1", "superadmin-1", "enjoy").Return(approved, nil).Once()
		app.store.Codes.(*storemock.MockCodesStore).On("GetPool", mock.Anything, sponsorID).Return(&store.CodePool{}, nil).Once()
		app.store.UserNotifications.(*storemock.MockUserNotificationsStore).On("Create", mock.Anything, mock.Anything).Return(nil)
		app.mailer.(*mailer.MockClient).On("SendKeyEmail", mock.Anything, mock.Anything, mock.Anything, mock.Anything).Return(nil)

		res := decide(app, newSuperAdminUser(), "approve")
		app.backgroundJobs.Wait()
		var body struct {
			Data CodeRequestResponse `json:"data"`
		}
		require.NoError(t, json.NewDecoder(res.Body).Decode(&body))
		require.NotNil(t, body.Data.Request.Code)
		assert.Equal(t, "NV-1", *body.Data.Request.Code)
	})

	t.Run("no codes left is a conflict", func(t *testing.T) {
		app := newTestApplication(t)
		app.store.Codes.(*storemock.MockCodesStore).On("ApproveRequest", mock.Anything, "req-1", "admin-1", "enjoy").
			Return(nil, store.ErrCodesExhausted).Once()
		assert.Equal(t, http.StatusConflict, decide(app, newAdminUser(), "approve").StatusCode)
	})

	t.Run("an unknown action is not found", func(t *testing.T) {
		assert.Equal(t, http.StatusNotFound, decide(newTestApplication(t), newAdminUser(), "steal").StatusCode)
	})
}

func TestImportCodes(t *testing.T) {
	post := func(app *application, codes []string) *http.Response {
		req := hardwareRequest(t, newSuperAdminUser(), http.MethodPost, "/superadmin/code-pools/"+sponsorID+"/codes", ImportCodesPayload{Codes: codes})
		return executeRequest(req, codesRouter(app)).Result()
	}

	t.Run("trims, drops blanks and repeats, and counts what was skipped", func(t *testing.T) {
		app := newTestApplication(t)
		app.store.Codes.(*storemock.MockCodesStore).On("ImportCodes", mock.Anything, sponsorID, []string{"A", "B"}).Return(1, nil).Once()

		res := post(app, []string{" A ", "B", "", "A"})
		assert.Equal(t, http.StatusOK, res.StatusCode)
		var body struct {
			Data ImportCodesResponse `json:"data"`
		}
		require.NoError(t, json.NewDecoder(res.Body).Decode(&body))
		assert.Equal(t, ImportCodesResponse{Added: 1, Skipped: 3}, body.Data)
	})

	t.Run("refuses an overlong code", func(t *testing.T) {
		res := post(newTestApplication(t), []string{strings.Repeat("x", codeMaxLen+1)})
		assert.Equal(t, http.StatusBadRequest, res.StatusCode)
	})
}
