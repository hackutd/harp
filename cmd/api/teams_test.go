package main

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/hackutd/harp/internal/mailer"
	"github.com/hackutd/harp/internal/store"
	"github.com/hackutd/harp/internal/store/storemock"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

// testTeam is a team of userIDs, each with an email of their own.
func testTeam(id string, userIDs ...string) *store.Team {
	t := &store.Team{ID: id, Name: "Team " + id, Members: []store.TeamMember{}, Invites: []store.TeamInvite{}}
	for _, u := range userIDs {
		t.Members = append(t.Members, store.TeamMember{UserID: u, Email: u + "@test.com"})
	}
	return t
}

func teamsRouter(app *application) chi.Router {
	r := chi.NewRouter()
	r.Get("/teams/me", app.getMyTeamHandler)
	r.Post("/teams", app.createTeamHandler)
	r.Post("/teams/me/invites", app.inviteToTeamHandler)
	r.Post("/teams/invites/{inviteID}/accept", app.acceptTeamInviteHandler)
	r.Get("/admin/teams", app.listTeamsHandler)
	return r
}

// teamHacker passes the RSVP gate for user-1.
func teamHacker(app *application) {
	app.store.Hardware.(*storemock.MockHardwareStore).On("Eligibility", mock.Anything, "user-1").
		Return(store.HardwareEligibility{Member: true}, nil).Once()
}

// expectMyTeam answers the myTeamResponse every team route ends with.
func expectMyTeam(app *application, team *store.Team) {
	teams := app.store.Teams.(*storemock.MockTeamsStore)
	if team == nil {
		teams.On("GetForUser", mock.Anything, "user-1").Return(nil, store.ErrNotFound).Once()
	} else {
		teams.On("GetForUser", mock.Anything, "user-1").Return(team, nil).Once()
	}
	teams.On("ListInvitesFor", mock.Anything, "user-1").Return([]store.TeamInvite{}, nil).Once()
}

func TestCleanTeamName(t *testing.T) {
	for in, want := range map[string]string{
		"  Byte   Me ": "Byte Me",
		"ok":           "ok",
	} {
		got, err := cleanTeamName(in)
		require.NoError(t, err, in)
		assert.Equal(t, want, got)
	}
	for _, bad := range []string{"", " x ", "this name is far too long for a team!"} {
		_, err := cleanTeamName(bad)
		assert.Error(t, err, bad)
	}
}

func TestTeamPhotoObjectTeam(t *testing.T) {
	team, ok := teamPhotoObjectTeam("team-photos/team-1/0123456789abcdef0123456789abcdef.webp")
	assert.True(t, ok)
	assert.Equal(t, "team-1", team)
	for _, bad := range []string{
		"profile-photos/team-1/0123456789abcdef0123456789abcdef.webp",
		"team-photos/team-1/short.webp",
		"team-photos/team-1/0123456789abcdef0123456789abcdef.gif",
	} {
		_, ok := teamPhotoObjectTeam(bad)
		assert.False(t, ok, bad)
	}
}

func TestGetMyTeam(t *testing.T) {
	t.Run("organizers are refused", func(t *testing.T) {
		app := newTestApplication(t)
		app.store.Hardware.(*storemock.MockHardwareStore).On("Eligibility", mock.Anything, "admin-1").
			Return(store.HardwareEligibility{}, nil).Once()

		rr := executeRequest(hardwareRequest(t, newAdminUser(), http.MethodGet, "/teams/me", nil), teamsRouter(app))
		checkResponseCode(t, http.StatusForbidden, rr.Code)
	})

	t.Run("a super admin previews it", func(t *testing.T) {
		app := newTestApplication(t)
		teams := app.store.Teams.(*storemock.MockTeamsStore)
		teams.On("GetForUser", mock.Anything, "superadmin-1").Return(nil, store.ErrNotFound).Once()
		teams.On("ListInvitesFor", mock.Anything, "superadmin-1").Return([]store.TeamInvite{}, nil).Once()

		rr := executeRequest(hardwareRequest(t, newSuperAdminUser(), http.MethodGet, "/teams/me", nil), teamsRouter(app))
		checkResponseCode(t, http.StatusOK, rr.Code)
	})

	t.Run("a hacker with no team gets null and the cap", func(t *testing.T) {
		app := newTestApplication(t)
		teamHacker(app)
		expectMyTeam(app, nil)

		rr := executeRequest(hardwareRequest(t, newTestUser(), http.MethodGet, "/teams/me", nil), teamsRouter(app))
		checkResponseCode(t, http.StatusOK, rr.Code)
		var body struct {
			Data MyTeamResponse `json:"data"`
		}
		require.NoError(t, json.Unmarshal(rr.Body.Bytes(), &body))
		assert.Nil(t, body.Data.Team)
		assert.Equal(t, 4, body.Data.MaxTeamSize)
	})
}

func TestCreateTeam(t *testing.T) {
	t.Run("a super admin can only preview", func(t *testing.T) {
		app := newTestApplication(t)
		app.store.Hardware.(*storemock.MockHardwareStore).On("Eligibility", mock.Anything, "superadmin-1").
			Return(store.HardwareEligibility{}, nil).Once()

		rr := executeRequest(hardwareRequest(t, newSuperAdminUser(), http.MethodPost, "/teams", TeamNamePayload{Name: "Admins"}), teamsRouter(app))
		checkResponseCode(t, http.StatusForbidden, rr.Code)
		assert.Contains(t, rr.Body.String(), "for hackers")
	})

	t.Run("a taken name is a conflict", func(t *testing.T) {
		app := newTestApplication(t)
		teamHacker(app)
		app.store.Teams.(*storemock.MockTeamsStore).On("Create", mock.Anything, "user-1", "Byte Me").
			Return(nil, store.ErrTeamNameTaken).Once()

		rr := executeRequest(hardwareRequest(t, newTestUser(), http.MethodPost, "/teams", TeamNamePayload{Name: " Byte  Me "}), teamsRouter(app))
		checkResponseCode(t, http.StatusConflict, rr.Code)
		assert.Contains(t, rr.Body.String(), "taken")
	})
}

func TestInviteToTeam(t *testing.T) {
	invite := func(app *application, email string) int {
		req := hardwareRequest(t, newTestUser(), http.MethodPost, "/teams/me/invites", TeamInvitePayload{Email: email})
		return executeRequest(req, teamsRouter(app)).Code
	}

	t.Run("refuses yourself", func(t *testing.T) {
		app := newTestApplication(t)
		teamHacker(app)
		checkResponseCode(t, http.StatusBadRequest, invite(app, "Hacker@test.com"))
	})

	t.Run("names an email without an account", func(t *testing.T) {
		app := newTestApplication(t)
		teamHacker(app)
		app.store.Hardware.(*storemock.MockHardwareStore).On("ResolveTeam", mock.Anything, []string{"ghost@test.com"}).
			Return([]store.HardwareTeamMember{}, nil).Once()

		req := hardwareRequest(t, newTestUser(), http.MethodPost, "/teams/me/invites", TeamInvitePayload{Email: "Ghost@test.com"})
		rr := executeRequest(req, teamsRouter(app))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
		assert.Contains(t, rr.Body.String(), "ghost@test.com")
	})

	t.Run("refuses a hacker without a confirmed RSVP", func(t *testing.T) {
		app := newTestApplication(t)
		teamHacker(app)
		app.store.Hardware.(*storemock.MockHardwareStore).On("ResolveTeam", mock.Anything, []string{"late@test.com"}).
			Return([]store.HardwareTeamMember{{UserID: "user-2", Email: "late@test.com", Role: store.RoleHacker}}, nil).Once()

		checkResponseCode(t, http.StatusBadRequest, invite(app, "late@test.com"))
	})

	t.Run("a full team is a conflict", func(t *testing.T) {
		app := newTestApplication(t)
		teamHacker(app)
		teams := app.store.Teams.(*storemock.MockTeamsStore)
		app.store.Hardware.(*storemock.MockHardwareStore).On("ResolveTeam", mock.Anything, []string{"mate@test.com"}).
			Return([]store.HardwareTeamMember{{UserID: "user-2", Email: "mate@test.com", Role: store.RoleHacker, Member: true}}, nil).Once()
		teams.On("GetForUser", mock.Anything, "user-1").Return(testTeam("team-1", "user-1"), nil).Once()
		teams.On("Invite", mock.Anything, "team-1", "user-1", "user-2").Return(nil, store.ErrTeamFull).Once()

		checkResponseCode(t, http.StatusConflict, invite(app, "mate@test.com"))
	})

	t.Run("invites and tells the invitee by push and email", func(t *testing.T) {
		app := newTestApplication(t)
		teamHacker(app)
		teams := app.store.Teams.(*storemock.MockTeamsStore)
		mail := app.mailer.(*mailer.MockClient)
		ada := "Ada"
		team := testTeam("team-1", "user-1")
		team.Members[0].FirstName = &ada
		app.store.Hardware.(*storemock.MockHardwareStore).On("ResolveTeam", mock.Anything, []string{"mate@test.com"}).
			Return([]store.HardwareTeamMember{{UserID: "user-2", Email: "mate@test.com", Role: store.RoleHacker, Member: true}}, nil).Once()
		teams.On("GetForUser", mock.Anything, "user-1").Return(team, nil).Once()
		// The invite row already carries the invitee's first name for the email.
		sam := " Sam "
		teams.On("Invite", mock.Anything, "team-1", "user-1", "user-2").
			Return(&store.TeamInvite{ID: "inv-1", InviteeFirstName: &sam}, nil).Once()
		app.store.UserNotifications.(*storemock.MockUserNotificationsStore).On("Create", mock.Anything,
			mock.MatchedBy(func(n *store.UserNotification) bool {
				return n.UserID == "user-2" && n.Title == "Ada invited you to Team team-1" && *n.URL == teamInviteURL
			})).Return(nil).Once()
		mail.On("SendKeyEmail", "mate@test.com", "Sam", mailer.KeyTeamInvite,
			mailer.TemplateData{TeamName: "Team team-1", InvitedBy: "Ada"}).Return(nil).Once()
		expectMyTeam(app, team)

		checkResponseCode(t, http.StatusCreated, invite(app, "mate@test.com"))
		app.backgroundJobs.Wait()
		mail.AssertExpectations(t)
		teams.AssertExpectations(t)
	})

	// Cancelling and inviting again must not become a way to spam someone.
	t.Run("re-inviting within the hour sends no second push or email", func(t *testing.T) {
		app := newTestApplication(t)
		hw := app.store.Hardware.(*storemock.MockHardwareStore)
		teams := app.store.Teams.(*storemock.MockTeamsStore)
		notes := app.store.UserNotifications.(*storemock.MockUserNotificationsStore)
		mail := app.mailer.(*mailer.MockClient)
		hw.On("Eligibility", mock.Anything, "user-1").Return(store.HardwareEligibility{Member: true}, nil).Twice()
		hw.On("ResolveTeam", mock.Anything, []string{"mate@test.com"}).
			Return([]store.HardwareTeamMember{{UserID: "user-2", Email: "mate@test.com", Role: store.RoleHacker, Member: true}}, nil).Twice()
		teams.On("GetForUser", mock.Anything, "user-1").Return(testTeam("team-1", "user-1"), nil)
		teams.On("ListInvitesFor", mock.Anything, "user-1").Return([]store.TeamInvite{}, nil)
		teams.On("Invite", mock.Anything, "team-1", "user-1", "user-2").Return(&store.TeamInvite{ID: "inv-1"}, nil).Twice()
		notes.On("Create", mock.Anything, mock.Anything).Return(nil).Once()
		mail.On("SendKeyEmail", "mate@test.com", "", mailer.KeyTeamInvite, mock.Anything).Return(nil).Once()

		checkResponseCode(t, http.StatusCreated, invite(app, "mate@test.com"))
		checkResponseCode(t, http.StatusCreated, invite(app, "mate@test.com"))
		app.backgroundJobs.Wait()
		teams.AssertNumberOfCalls(t, "Invite", 2)
		notes.AssertNumberOfCalls(t, "Create", 1)
		mail.AssertNumberOfCalls(t, "SendKeyEmail", 1)
	})
}

func TestAcceptTeamInvite(t *testing.T) {
	app := newTestApplication(t)
	teamHacker(app)
	joined := testTeam("team-1", "user-2", "user-1")
	app.store.Teams.(*storemock.MockTeamsStore).On("AcceptInvite", mock.Anything, "inv-1", "user-1").Return(joined, nil, nil).Once()
	notifs := app.store.UserNotifications.(*storemock.MockUserNotificationsStore)
	notifs.On("Create", mock.Anything, mock.MatchedBy(func(n *store.UserNotification) bool {
		return n.UserID == "user-2" && n.Title == "user-1@test.com joined Team team-1"
	})).Return(nil).Once()
	expectMyTeam(app, joined)

	rr := executeRequest(hardwareRequest(t, newTestUser(), http.MethodPost, "/teams/invites/inv-1/accept", nil), teamsRouter(app))
	checkResponseCode(t, http.StatusOK, rr.Code)
	notifs.AssertExpectations(t)
}

func TestListTeams(t *testing.T) {
	app := newTestApplication(t)
	app.store.Teams.(*storemock.MockTeamsStore).On("List", mock.Anything, "ada").
		Return([]store.Team{*testTeam("team-1", "user-1")}, nil).Once()

	rr := executeRequest(hardwareRequest(t, newAdminUser(), http.MethodGet, "/admin/teams?q=ada", nil), teamsRouter(app))
	checkResponseCode(t, http.StatusOK, rr.Code)
	var body struct {
		Data TeamsListResponse `json:"data"`
	}
	require.NoError(t, json.Unmarshal(rr.Body.Bytes(), &body))
	require.Len(t, body.Data.Teams, 1)
	assert.Len(t, body.Data.Teams[0].Members, 1)
}
