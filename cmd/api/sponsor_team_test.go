package main

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/hackutd/harp/internal/store"
	"github.com/hackutd/harp/internal/store/storemock"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

// teamRequest is a signed-in Acme recruiter acting on testApplicantID.
func teamRequest(t *testing.T, method, body string) *http.Request {
	t.Helper()
	req, err := http.NewRequest(method, "/", bytes.NewBufferString(body))
	require.NoError(t, err)
	req = setUserContext(req, newSponsorUser())
	req = req.WithContext(context.WithValue(req.Context(), sponsorAccessContextKey,
		&store.SponsorAccess{SponsorID: testSponsorID, SponsorName: "Acme", ExpiresAt: time.Now().Add(time.Hour)}))
	return withApplicantParam(req, testApplicantID)
}

func expectTeamApplicant(app *application) {
	expectSponsorView(app)
	a := testApplicant()
	app.store.Application.(*storemock.MockApplicationStore).
		On("GetForSponsor", mock.Anything, testApplicantID, "opt_in_sponsors", testSponsorID).Return(&a, nil)
}

func TestSaveSponsorNote(t *testing.T) {
	t.Run("saves and returns the team's notes", func(t *testing.T) {
		app := newTestApplication(t)
		expectTeamApplicant(app)
		team := app.store.SponsorTeam.(*storemock.MockSponsorTeamStore)
		team.On("SaveNote", mock.Anything, testSponsorID, testApplicantID, "sponsor-1", "Strong Go").Return(nil)
		team.On("ListNotes", mock.Anything, testSponsorID, testApplicantID).Return([]store.SponsorApplicantNote{
			{AuthorID: "sponsor-1", AuthorEmail: "recruiter@acme.com", Notes: "Strong Go"},
		}, nil)

		rr := executeRequest(teamRequest(t, http.MethodPut, `{"notes":"Strong Go"}`), http.HandlerFunc(app.saveSponsorNoteHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct {
			Data SponsorNotesResponse `json:"data"`
		}
		require.NoError(t, json.NewDecoder(rr.Body).Decode(&body))
		require.Len(t, body.Data.Notes, 1)
		assert.Equal(t, "recruiter@acme.com", body.Data.Notes[0].AuthorEmail)
		team.AssertExpectations(t)
	})

	t.Run("a super admin preview is read-only", func(t *testing.T) {
		app := newTestApplication(t)
		req, err := http.NewRequest(http.MethodPut, "/", bytes.NewBufferString(`{"notes":"x"}`))
		require.NoError(t, err)
		req = withApplicantParam(setUserContext(req, newSuperAdminUser()), testApplicantID)

		rr := executeRequest(req, http.HandlerFunc(app.saveSponsorNoteHandler))
		checkResponseCode(t, http.StatusForbidden, rr.Code)
	})

	t.Run("a note over 5000 characters is a 400", func(t *testing.T) {
		app := newTestApplication(t)
		long, err := json.Marshal(map[string]string{"notes": string(bytes.Repeat([]byte("a"), 5001))})
		require.NoError(t, err)

		rr := executeRequest(teamRequest(t, http.MethodPut, string(long)), http.HandlerFunc(app.saveSponsorNoteHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	})

	t.Run("an applicant the sponsor cannot see is a 404", func(t *testing.T) {
		app := newTestApplication(t)
		expectSponsorView(app)
		app.store.Application.(*storemock.MockApplicationStore).
			On("GetForSponsor", mock.Anything, testApplicantID, "opt_in_sponsors", testSponsorID).Return(nil, store.ErrNotFound)

		rr := executeRequest(teamRequest(t, http.MethodPut, `{"notes":"x"}`), http.HandlerFunc(app.saveSponsorNoteHandler))
		checkResponseCode(t, http.StatusNotFound, rr.Code)
	})
}

func TestListSponsorNotes(t *testing.T) {
	t.Run("a super admin preview sees no notes", func(t *testing.T) {
		app := newTestApplication(t)
		expectSponsorView(app)
		a := testApplicant()
		app.store.Application.(*storemock.MockApplicationStore).
			On("GetForSponsor", mock.Anything, testApplicantID, "opt_in_sponsors", "").Return(&a, nil)
		req := withApplicantParam(sponsorRequest(t, "/"), testApplicantID)

		rr := executeRequest(req, http.HandlerFunc(app.listSponsorNotesHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)
		assert.JSONEq(t, `{"data":{"notes":[]}}`, rr.Body.String())
	})
}

func TestSetSponsorStar(t *testing.T) {
	t.Run("stars for the team", func(t *testing.T) {
		app := newTestApplication(t)
		expectTeamApplicant(app)
		team := app.store.SponsorTeam.(*storemock.MockSponsorTeamStore)
		team.On("SetStar", mock.Anything, testSponsorID, testApplicantID, "sponsor-1", true).Return(nil)

		rr := executeRequest(teamRequest(t, http.MethodPut, `{"starred":true}`), http.HandlerFunc(app.setSponsorStarHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)
		team.AssertExpectations(t)
	})

	t.Run("starred is required", func(t *testing.T) {
		app := newTestApplication(t)
		rr := executeRequest(teamRequest(t, http.MethodPut, `{}`), http.HandlerFunc(app.setSponsorStarHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	})
}

func TestSetSponsorViewed(t *testing.T) {
	t.Run("marks viewed for the team", func(t *testing.T) {
		app := newTestApplication(t)
		expectTeamApplicant(app)
		team := app.store.SponsorTeam.(*storemock.MockSponsorTeamStore)
		team.On("SetViewed", mock.Anything, testSponsorID, testApplicantID, "sponsor-1", true).Return(nil)

		rr := executeRequest(teamRequest(t, http.MethodPut, `{"viewed":true}`), http.HandlerFunc(app.setSponsorViewedHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)
		assert.JSONEq(t, `{"data":{"viewed":true}}`, rr.Body.String())
		team.AssertExpectations(t)
	})

	t.Run("unmarks viewed", func(t *testing.T) {
		app := newTestApplication(t)
		expectTeamApplicant(app)
		team := app.store.SponsorTeam.(*storemock.MockSponsorTeamStore)
		team.On("SetViewed", mock.Anything, testSponsorID, testApplicantID, "sponsor-1", false).Return(nil)

		rr := executeRequest(teamRequest(t, http.MethodPut, `{"viewed":false}`), http.HandlerFunc(app.setSponsorViewedHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)
		team.AssertExpectations(t)
	})

	t.Run("viewed is required", func(t *testing.T) {
		app := newTestApplication(t)
		rr := executeRequest(teamRequest(t, http.MethodPut, `{}`), http.HandlerFunc(app.setSponsorViewedHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	})

	t.Run("a super admin preview is read-only", func(t *testing.T) {
		app := newTestApplication(t)
		req, err := http.NewRequest(http.MethodPut, "/", bytes.NewBufferString(`{"viewed":true}`))
		require.NoError(t, err)
		req = withApplicantParam(setUserContext(req, newSuperAdminUser()), testApplicantID)

		rr := executeRequest(req, http.HandlerFunc(app.setSponsorViewedHandler))
		checkResponseCode(t, http.StatusForbidden, rr.Code)
	})

	t.Run("an applicant the sponsor cannot see is a 404", func(t *testing.T) {
		app := newTestApplication(t)
		expectSponsorView(app)
		app.store.Application.(*storemock.MockApplicationStore).
			On("GetForSponsor", mock.Anything, testApplicantID, "opt_in_sponsors", testSponsorID).Return(nil, store.ErrNotFound)

		rr := executeRequest(teamRequest(t, http.MethodPut, `{"viewed":true}`), http.HandlerFunc(app.setSponsorViewedHandler))
		checkResponseCode(t, http.StatusNotFound, rr.Code)
	})
}

func TestListSponsorTeam(t *testing.T) {
	t.Run("links a photo only for members with an open card", func(t *testing.T) {
		app := newTestApplication(t)
		name, path := "Ada", "photos/ada.jpg"
		app.store.SponsorTeam.(*storemock.MockSponsorTeamStore).On("ListMembers", mock.Anything, testSponsorID).Return([]store.SponsorTeamMember{
			{UserID: "u-ada", Email: "ada@acme.com", DisplayName: &name, PhotoPath: &path},
			{UserID: "u-bob", Email: "bob@acme.com", PhotoPath: &path},
		}, nil)

		rr := executeRequest(teamRequest(t, http.MethodGet, ""), http.HandlerFunc(app.listSponsorTeamHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct {
			Data SponsorTeamResponse `json:"data"`
		}
		require.NoError(t, json.NewDecoder(rr.Body).Decode(&body))
		require.Len(t, body.Data.Members, 2)
		require.NotNil(t, body.Data.Members[0].PhotoURL)
		assert.Contains(t, *body.Data.Members[0].PhotoURL, "/v1/directory/u-ada/photo")
		assert.Nil(t, body.Data.Members[1].PhotoURL)
	})

	t.Run("a super admin preview has no team", func(t *testing.T) {
		app := newTestApplication(t)
		req, err := http.NewRequest(http.MethodGet, "/", nil)
		require.NoError(t, err)
		req = setUserContext(req, newSuperAdminUser())

		rr := executeRequest(req, http.HandlerFunc(app.listSponsorTeamHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)
		assert.JSONEq(t, `{"data":{"members":[]}}`, rr.Body.String())
	})
}
