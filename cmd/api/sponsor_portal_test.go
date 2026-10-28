package main

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/hackutd/harp/internal/gcs"
	"github.com/hackutd/harp/internal/store"
	"github.com/hackutd/harp/internal/store/storemock"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

const testApplicantID = "11111111-2222-3333-4444-555555555555"

func newSponsorUser() *store.User {
	return &store.User{
		ID:         "sponsor-1",
		Email:      "recruiter@acme.com",
		Role:       store.RoleSponsor,
		AuthMethod: store.AuthMethodPasswordless,
	}
}

var testSponsorSchema = []store.ApplicationSchemaField{
	{ID: "first_name", Type: "text", Label: "First Name"},
	{ID: "race", Type: "text", Label: "Race"},
	{ID: "major", Type: "text", Label: "Major"},
	{ID: "level_of_study", Type: "select", Label: "Level of Study", Options: []string{"Junior", "Senior"}},
	{ID: "skills", Type: "multi_select", Label: "Skills", Options: []string{"Go", "Rust"}},
	{ID: "hackathons_attended", Type: "number", Label: "Hackathons"},
	{ID: "opt_in_sponsors", Type: "checkbox", Label: "Share with sponsors"},
}

// expectSponsorView stubs the settings every sponsor handler reads: consent
// on opt_in_sponsors, with race deliberately not visible.
func expectSponsorView(app *application) {
	settings := app.store.Settings.(*storemock.MockSettingsStore)
	settings.On("GetSponsorPortal", mock.Anything).Return(store.SponsorPortalSettings{
		ConsentField:  "opt_in_sponsors",
		VisibleFields: []string{"major", "level_of_study", "skills", "hackathons_attended"},
	}, nil)
	settings.On("GetApplicationSchema", mock.Anything).Return(testSponsorSchema, nil)
	settings.On("GetPriorityDeadline", mock.Anything).Return((*time.Time)(nil), nil)
}

func withApplicantParam(req *http.Request, id string) *http.Request {
	rctx := chi.NewRouteContext()
	rctx.URLParams.Add("applicationID", id)
	return req.WithContext(context.WithValue(req.Context(), chi.RouteCtxKey, rctx))
}

func sponsorRequest(t *testing.T, target string) *http.Request {
	t.Helper()
	req, err := http.NewRequest(http.MethodGet, target, nil)
	require.NoError(t, err)
	return setUserContext(req, newSponsorUser())
}

func testApplicant() store.SponsorApplicant {
	first, last := "Ada", "Lovelace"
	path := "hackathons/x/resumes/ada.pdf"
	return store.SponsorApplicant{
		ID: testApplicantID, FirstName: &first, LastName: &last, Email: "ada@utd.edu",
		ResumePath: &path, HasResume: true,
		Responses: map[string]any{"first_name": "Ada", "race": "secret", "major": "CS", "opt_in_sponsors": true},
	}
}

func TestRequireSponsorMiddleware(t *testing.T) {
	ok := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(http.StatusOK) })

	cases := []struct {
		name   string
		user   *store.User
		access func(*storemock.MockSponsorAccessStore)
		want   int
	}{
		{name: "hacker is refused", user: newTestUser(), want: http.StatusForbidden},
		{name: "admin is refused", user: newAdminUser(), want: http.StatusForbidden},
		{name: "super admin previews", user: newSuperAdminUser(), want: http.StatusOK},
		{
			name: "sponsor with active access passes", user: newSponsorUser(), want: http.StatusOK,
			access: func(m *storemock.MockSponsorAccessStore) {
				m.On("FindActive", mock.Anything, "recruiter@acme.com").Return(&store.SponsorAccess{SponsorName: "Acme"}, nil)
			},
		},
		{
			name: "sponsor with expired access is refused", user: newSponsorUser(), want: http.StatusForbidden,
			access: func(m *storemock.MockSponsorAccessStore) {
				m.On("FindActive", mock.Anything, "recruiter@acme.com").Return(nil, store.ErrNotFound)
			},
		},
		{
			name: "access lookup failure is a 500", user: newSponsorUser(), want: http.StatusInternalServerError,
			access: func(m *storemock.MockSponsorAccessStore) {
				m.On("FindActive", mock.Anything, "recruiter@acme.com").Return(nil, errors.New("db down"))
			},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			app := newTestApplication(t)
			if tc.access != nil {
				tc.access(app.store.SponsorAccess.(*storemock.MockSponsorAccessStore))
			}
			req := setUserContext(httpGet(t, "/"), tc.user)
			rr := executeRequest(req, app.RequireSponsorMiddleware(ok))
			checkResponseCode(t, tc.want, rr.Code)
		})
	}
}

func TestSponsorIsKeptOffHackerRoutes(t *testing.T) {
	app := newTestApplication(t)
	ok := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(http.StatusOK) })

	rr := executeRequest(setUserContext(httpGet(t, "/"), newSponsorUser()),
		app.RequireRoleMiddleware(store.RoleHacker)(ok))
	checkResponseCode(t, http.StatusForbidden, rr.Code)
}

func httpGet(t *testing.T, target string) *http.Request {
	t.Helper()
	req, err := http.NewRequest(http.MethodGet, target, nil)
	require.NoError(t, err)
	return req
}

func TestParseSponsorQuery(t *testing.T) {
	app := newTestApplication(t)
	expectSponsorView(app)
	view, err := app.loadSponsorView(httpGet(t, "/"))
	require.NoError(t, err)

	parse := func(filters string) (store.SponsorApplicantQuery, error) {
		return view.parseSponsorQuery(httpGet(t, "/?filters="+url.QueryEscape(filters)))
	}

	t.Run("accepts one filter per field type", func(t *testing.T) {
		q, err := parse(`[
			{"field":"major","op":"contains","values":["comp"]},
			{"field":"level_of_study","op":"in","values":["Junior","Senior"]},
			{"field":"skills","op":"any","values":["Go"]},
			{"field":"hackathons_attended","op":"range","min":2}
		]`)
		require.NoError(t, err)
		assert.Equal(t, "opt_in_sponsors", q.ConsentField)
		assert.Len(t, q.Filters, 4)
	})

	rejected := map[string]string{
		"hidden field":          `[{"field":"race","op":"contains","values":["x"]}]`,
		"unknown field":         `[{"field":"nope","op":"contains","values":["x"]}]`,
		"wrong op for type":     `[{"field":"level_of_study","op":"contains","values":["x"]}]`,
		"select without values": `[{"field":"level_of_study","op":"in","values":[]}]`,
		"empty value":           `[{"field":"major","op":"contains","values":[""]}]`,
		"range without bounds":  `[{"field":"hackathons_attended","op":"range"}]`,
		"not json":              `major=cs`,
		"too many values":       `[{"field":"skills","op":"any","values":[` + strings.Repeat(`"Go",`, maxSponsorValues) + `"Go"]}]`,
	}
	for name, filters := range rejected {
		t.Run("rejects "+name, func(t *testing.T) {
			_, err := parse(filters)
			assert.Error(t, err)
		})
	}

	t.Run("search splits words and only looks at visible fields", func(t *testing.T) {
		q, err := view.parseSponsorQuery(httpGet(t, "/?search="+url.QueryEscape("  cs   junior ")))
		require.NoError(t, err)
		assert.Equal(t, []string{"cs", "junior"}, q.Search)
		assert.Equal(t, []string{"major", "level_of_study", "skills", "hackathons_attended"}, q.SearchFields)
	})

	t.Run("rejects too many search words", func(t *testing.T) {
		_, err := view.parseSponsorQuery(httpGet(t, "/?search="+url.QueryEscape(strings.Repeat("a ", maxSponsorSearchTerms+1))))
		assert.Error(t, err)
	})

	t.Run("reads starred and a bulk selection", func(t *testing.T) {
		q, err := view.parseSponsorQuery(httpGet(t, "/?starred=true&ids="+testApplicantID))
		require.NoError(t, err)
		assert.True(t, q.StarredOnly)
		assert.Equal(t, []string{testApplicantID}, q.IDs)
	})

	t.Run("rejects ids that are not application IDs", func(t *testing.T) {
		_, err := view.parseSponsorQuery(httpGet(t, "/?ids="+testApplicantID+",not-a-uuid"))
		assert.Error(t, err)
	})

	t.Run("rejects a selection over the cap", func(t *testing.T) {
		ids := strings.TrimSuffix(strings.Repeat(testApplicantID+",", maxSponsorSelection+1), ",")
		_, err := view.parseSponsorQuery(httpGet(t, "/?ids="+ids))
		assert.Error(t, err)
	})

	t.Run("rejects a non-boolean checked_in", func(t *testing.T) {
		_, err := view.parseSponsorQuery(httpGet(t, "/?checked_in=maybe"))
		assert.Error(t, err)
	})

	t.Run("priority carries the deadline, nil when none is set", func(t *testing.T) {
		q, err := view.parseSponsorQuery(httpGet(t, "/?priority=true"))
		require.NoError(t, err)
		assert.True(t, q.PriorityOnly)
		assert.Nil(t, q.PriorityDeadline)

		deadline := time.Date(2026, 10, 1, 5, 0, 0, 0, time.UTC)
		withDeadline := *view
		withDeadline.priorityDeadline = &deadline
		q, err = withDeadline.parseSponsorQuery(httpGet(t, "/?priority=true"))
		require.NoError(t, err)
		assert.True(t, q.PriorityOnly)
		assert.Equal(t, &deadline, q.PriorityDeadline)

		q, err = withDeadline.parseSponsorQuery(httpGet(t, "/"))
		require.NoError(t, err)
		assert.False(t, q.PriorityOnly)
	})

	t.Run("interest adds the hidden answer and the deadline", func(t *testing.T) {
		_, err := view.parseSponsorQuery(httpGet(t, "/?interest=true"))
		assert.Error(t, err, "no interest question is set")

		deadline := time.Date(2026, 10, 1, 5, 0, 0, 0, time.UTC)
		withInterest := *view
		withInterest.priorityDeadline = &deadline
		withInterest.interestField = "race" // not visible to sponsors
		withInterest.interestOption = "Yes"
		q, err := withInterest.parseSponsorQuery(httpGet(t, "/?interest=true&filters="+url.QueryEscape(`[{"field":"major","op":"contains","values":["comp"]}]`)))
		require.NoError(t, err)
		assert.True(t, q.PriorityOnly)
		assert.Equal(t, &deadline, q.PriorityDeadline)
		require.Len(t, q.Filters, 2)
		assert.Equal(t, store.SponsorFieldFilter{Field: "race", Op: store.SponsorOpIn, Values: []string{"Yes"}}, q.Filters[1])

		q, err = withInterest.parseSponsorQuery(httpGet(t, "/?interest=false"))
		require.NoError(t, err)
		assert.False(t, q.PriorityOnly)
		assert.Empty(t, q.Filters)
	})

	t.Run("status narrows to one non-draft status", func(t *testing.T) {
		q, err := view.parseSponsorQuery(httpGet(t, "/?status=accepted"))
		require.NoError(t, err)
		assert.Equal(t, store.StatusAccepted, q.Status)

		q, err = view.parseSponsorQuery(httpGet(t, "/"))
		require.NoError(t, err)
		assert.Empty(t, q.Status)

		for _, bad := range []string{"draft", "maybe"} {
			_, err = view.parseSponsorQuery(httpGet(t, "/?status="+bad))
			assert.Error(t, err, bad)
		}
	})

	t.Run("interest needs on-site interviews", func(t *testing.T) {
		deadline := time.Date(2026, 10, 1, 5, 0, 0, 0, time.UTC)
		gold := *view
		gold.priorityDeadline = &deadline
		gold.interestField = "race"
		gold.interestOption = "Yes"
		gold.onsiteInterviews = false
		_, err := gold.parseSponsorQuery(httpGet(t, "/?interest=true"))
		assert.Error(t, err)

		_, err = gold.parseSponsorQuery(httpGet(t, "/?interest=false"))
		assert.NoError(t, err)
	})

	t.Run("rejects a non-boolean priority", func(t *testing.T) {
		_, err := view.parseSponsorQuery(httpGet(t, "/?priority=maybe"))
		assert.Error(t, err)
	})

	t.Run("reads viewed either way", func(t *testing.T) {
		q, err := view.parseSponsorQuery(httpGet(t, "/?viewed=false"))
		require.NoError(t, err)
		require.NotNil(t, q.Viewed)
		assert.False(t, *q.Viewed)

		q, err = view.parseSponsorQuery(httpGet(t, "/"))
		require.NoError(t, err)
		assert.Nil(t, q.Viewed)
	})

	t.Run("rejects a non-boolean viewed", func(t *testing.T) {
		_, err := view.parseSponsorQuery(httpGet(t, "/?viewed=maybe"))
		assert.Error(t, err)
	})
}

func TestListSponsorApplicants(t *testing.T) {
	t.Run("strips answers sponsors may not see", func(t *testing.T) {
		app := newTestApplication(t)
		expectSponsorView(app)
		apps := app.store.Application.(*storemock.MockApplicationStore)
		apps.On("ListForSponsor", mock.Anything, mock.MatchedBy(func(q store.SponsorApplicantQuery) bool {
			return q.ConsentField == "opt_in_sponsors"
		}), (*store.ApplicationCursor)(nil), store.DirectionForward, 50).
			Return(&store.SponsorApplicantListResult{Applicants: []store.SponsorApplicant{testApplicant()}}, nil)

		rr := executeRequest(sponsorRequest(t, "/"), http.HandlerFunc(app.listSponsorApplicantsHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct {
			Data store.SponsorApplicantListResult `json:"data"`
		}
		require.NoError(t, json.NewDecoder(rr.Body).Decode(&body))
		require.Len(t, body.Data.Applicants, 1)
		assert.Equal(t, map[string]any{"major": "CS"}, body.Data.Applicants[0].Responses)
		assert.NotContains(t, rr.Body.String(), "resumes/")
	})

	t.Run("bad filter is a 400", func(t *testing.T) {
		app := newTestApplication(t)
		expectSponsorView(app)
		rr := executeRequest(sponsorRequest(t, "/?filters=nope"), http.HandlerFunc(app.listSponsorApplicantsHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	})
}

func TestSponsorViewOnsiteInterviews(t *testing.T) {
	for _, tc := range []struct {
		name   string
		access *store.SponsorAccess
		want   bool
	}{
		{"super admin preview", nil, true},
		{"title", &store.SponsorAccess{SponsorTier: "Title"}, true},
		{"platinum", &store.SponsorAccess{SponsorTier: "Platinum"}, true},
		{"gold", &store.SponsorAccess{SponsorTier: "Gold"}, false},
		{"gold with the special offer", &store.SponsorAccess{SponsorTier: "Gold", OnsiteInterviews: true}, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			app := newTestApplication(t)
			expectSponsorView(app)
			req := httpGet(t, "/")
			if tc.access != nil {
				req = req.WithContext(context.WithValue(req.Context(), sponsorAccessContextKey, tc.access))
			}
			view, err := app.loadSponsorView(req)
			require.NoError(t, err)
			assert.Equal(t, tc.want, view.onsiteInterviews)
		})
	}
}

func TestGetSponsorApplicantStats(t *testing.T) {
	t.Run("counts the pool for the sponsor's team", func(t *testing.T) {
		app := newTestApplication(t)
		expectSponsorView(app)
		app.store.Application.(*storemock.MockApplicationStore).
			On("StatsForSponsor", mock.Anything, "opt_in_sponsors", testSponsorID).
			Return(&store.SponsorApplicantStats{Total: 310, WithResume: 287, Starred: 24, Viewed: 130}, nil)

		req := sponsorRequest(t, "/")
		req = req.WithContext(context.WithValue(req.Context(), sponsorAccessContextKey,
			&store.SponsorAccess{SponsorID: testSponsorID, SponsorName: "Acme", ExpiresAt: time.Now().Add(time.Hour)}))
		rr := executeRequest(req, http.HandlerFunc(app.getSponsorApplicantStatsHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)
		assert.JSONEq(t, `{"data":{"total":310,"with_resume":287,"starred":24,"viewed":130}}`, rr.Body.String())
	})

	t.Run("a super admin preview counts without a team", func(t *testing.T) {
		app := newTestApplication(t)
		expectSponsorView(app)
		app.store.Application.(*storemock.MockApplicationStore).
			On("StatsForSponsor", mock.Anything, "opt_in_sponsors", "").
			Return(&store.SponsorApplicantStats{Total: 310, WithResume: 287}, nil)

		rr := executeRequest(setUserContext(httpGet(t, "/"), newSuperAdminUser()), http.HandlerFunc(app.getSponsorApplicantStatsHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)
	})
}

func TestGetSponsorApplicant(t *testing.T) {
	t.Run("returns the applicant without hidden answers", func(t *testing.T) {
		app := newTestApplication(t)
		expectSponsorView(app)
		a := testApplicant()
		app.store.Application.(*storemock.MockApplicationStore).
			On("GetForSponsor", mock.Anything, testApplicantID, "opt_in_sponsors", "").Return(&a, nil)

		req := withApplicantParam(sponsorRequest(t, "/"), testApplicantID)
		rr := executeRequest(req, http.HandlerFunc(app.getSponsorApplicantHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)
		assert.NotContains(t, rr.Body.String(), "secret")
	})

	t.Run("unconsented or draft is a 404", func(t *testing.T) {
		app := newTestApplication(t)
		expectSponsorView(app)
		app.store.Application.(*storemock.MockApplicationStore).
			On("GetForSponsor", mock.Anything, testApplicantID, "opt_in_sponsors", "").Return(nil, store.ErrNotFound)

		req := withApplicantParam(sponsorRequest(t, "/"), testApplicantID)
		rr := executeRequest(req, http.HandlerFunc(app.getSponsorApplicantHandler))
		checkResponseCode(t, http.StatusNotFound, rr.Code)
	})

	t.Run("non-uuid id is a 400", func(t *testing.T) {
		app := newTestApplication(t)
		expectSponsorView(app)
		req := withApplicantParam(sponsorRequest(t, "/"), "not-a-uuid")
		rr := executeRequest(req, http.HandlerFunc(app.getSponsorApplicantHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	})
}

func TestGetSponsorApplicantResumeURL(t *testing.T) {
	t.Run("signs the resume", func(t *testing.T) {
		app := newTestApplication(t)
		expectSponsorView(app)
		a := testApplicant()
		app.store.Application.(*storemock.MockApplicationStore).
			On("GetForSponsor", mock.Anything, testApplicantID, "opt_in_sponsors", "").Return(&a, nil)
		app.gcsClient.(*gcs.MockClient).
			On("GenerateDownloadURL", mock.Anything, *a.ResumePath).Return("https://signed", nil)

		req := withApplicantParam(sponsorRequest(t, "/"), testApplicantID)
		rr := executeRequest(req, http.HandlerFunc(app.getSponsorApplicantResumeURLHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)
		assert.Contains(t, rr.Body.String(), "https://signed")
	})

	t.Run("no resume is a 404", func(t *testing.T) {
		app := newTestApplication(t)
		expectSponsorView(app)
		a := testApplicant()
		a.ResumePath = nil
		app.store.Application.(*storemock.MockApplicationStore).
			On("GetForSponsor", mock.Anything, testApplicantID, "opt_in_sponsors", "").Return(&a, nil)

		req := withApplicantParam(sponsorRequest(t, "/"), testApplicantID)
		rr := executeRequest(req, http.HandlerFunc(app.getSponsorApplicantResumeURLHandler))
		checkResponseCode(t, http.StatusNotFound, rr.Code)
	})

	t.Run("gcs not configured is a 503", func(t *testing.T) {
		app := newTestApplication(t)
		expectSponsorView(app)
		a := testApplicant()
		app.store.Application.(*storemock.MockApplicationStore).
			On("GetForSponsor", mock.Anything, testApplicantID, "opt_in_sponsors", "").Return(&a, nil)
		app.gcsClient = nil

		req := withApplicantParam(sponsorRequest(t, "/"), testApplicantID)
		rr := executeRequest(req, http.HandlerFunc(app.getSponsorApplicantResumeURLHandler))
		checkResponseCode(t, http.StatusServiceUnavailable, rr.Code)
	})
}

func TestExportSponsorApplicantsCSV(t *testing.T) {
	app := newTestApplication(t)
	expectSponsorView(app)
	a := testApplicant()
	a.Responses["major"] = "=HYPERLINK(\"http://evil\")"
	a.Responses["skills"] = []any{"Go", "Rust"}
	app.store.Application.(*storemock.MockApplicationStore).
		On("ListAllForSponsor", mock.Anything, mock.Anything, maxSponsorExportRows).Return([]store.SponsorApplicant{a}, nil)

	rr := executeRequest(sponsorRequest(t, "/"), http.HandlerFunc(app.exportSponsorApplicantsCSVHandler))
	checkResponseCode(t, http.StatusOK, rr.Code)

	rows, err := csv.NewReader(rr.Body).ReadAll()
	require.NoError(t, err)
	require.Len(t, rows, 2)
	assert.Equal(t, []string{"First name", "Last name", "Email", "Checked in", "Has resume",
		"Major", "Level of Study", "Skills", "Hackathons"}, rows[0])
	assert.Equal(t, "'=HYPERLINK(\"http://evil\")", rows[1][5], "formula is defused")
	assert.Equal(t, "Go; Rust", rows[1][7])
	assert.NotContains(t, strings.Join(rows[1], ","), "secret", "hidden answers stay out")
}

func TestDownloadSponsorResumesZip(t *testing.T) {
	app := newTestApplication(t)
	expectSponsorView(app)

	ok := testApplicant()
	broken := testApplicant()
	broken.ID = "99999999-2222-3333-4444-555555555555"
	brokenPath := "hackathons/x/resumes/broken.pdf"
	broken.ResumePath = &brokenPath

	apps := app.store.Application.(*storemock.MockApplicationStore)
	apps.On("ListResumesForSponsor", mock.Anything, mock.Anything, 0, sponsorZipPartSize).
		Return([]store.SponsorApplicant{ok, broken}, nil)
	apps.On("ListResumesForSponsor", mock.Anything, mock.Anything, 2*sponsorZipPartSize, sponsorZipPartSize).
		Return([]store.SponsorApplicant{ok}, nil)
	apps.On("ListResumesForSponsor", mock.Anything, mock.Anything, 3*sponsorZipPartSize, sponsorZipPartSize).
		Return([]store.SponsorApplicant{}, nil)
	mockGCS := app.gcsClient.(*gcs.MockClient)
	mockGCS.On("OpenObject", mock.Anything, *ok.ResumePath).Return(io.NopCloser(strings.NewReader("%PDF-ada")), nil)
	mockGCS.On("OpenObject", mock.Anything, brokenPath).Return(nil, errors.New("object gone"))

	t.Run("first part by default", func(t *testing.T) {
		rr := executeRequest(sponsorRequest(t, "/"), http.HandlerFunc(app.downloadSponsorResumesZipHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)
		assert.Equal(t, "application/zip", rr.Header().Get("Content-Type"))
		assert.Equal(t, `attachment; filename="resumes_1-2.zip"`, rr.Header().Get("Content-Disposition"))

		body := rr.Body.Bytes()
		zr, err := zip.NewReader(bytes.NewReader(body), int64(len(body)))
		require.NoError(t, err)
		require.Len(t, zr.File, 2, "the broken object is skipped")
		assert.Equal(t, "Lovelace_Ada_11111111.pdf", zr.File[0].Name)
		assert.Equal(t, "%PDF-ada", readZipFile(t, zr.File[0]))
		assert.Equal(t, "missing.txt", zr.File[1].Name)
		assert.Contains(t, readZipFile(t, zr.File[1]), "Lovelace_Ada_99999999.pdf")
	})

	t.Run("a later part skips the earlier ones and is named by its range", func(t *testing.T) {
		rr := executeRequest(sponsorRequest(t, "/?part=3"), http.HandlerFunc(app.downloadSponsorResumesZipHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)
		assert.Equal(t, `attachment; filename="resumes_401-401.zip"`, rr.Header().Get("Content-Disposition"))
	})

	t.Run("a part where no resume can be fetched is an error, not an empty zip", func(t *testing.T) {
		apps.On("ListResumesForSponsor", mock.Anything, mock.Anything, sponsorZipPartSize, sponsorZipPartSize).
			Return([]store.SponsorApplicant{broken}, nil)
		rr := executeRequest(sponsorRequest(t, "/?part=2"), http.HandlerFunc(app.downloadSponsorResumesZipHandler))
		checkResponseCode(t, http.StatusBadGateway, rr.Code)
		assert.Empty(t, rr.Header().Get("Content-Disposition"))
	})

	t.Run("a part past the end is a 404", func(t *testing.T) {
		rr := executeRequest(sponsorRequest(t, "/?part=4"), http.HandlerFunc(app.downloadSponsorResumesZipHandler))
		checkResponseCode(t, http.StatusNotFound, rr.Code)
	})

	t.Run("a bad part is a 400", func(t *testing.T) {
		for _, part := range []string{"0", "-1", "two"} {
			rr := executeRequest(sponsorRequest(t, "/?part="+part), http.HandlerFunc(app.downloadSponsorResumesZipHandler))
			checkResponseCode(t, http.StatusBadRequest, rr.Code)
		}
	})
}

func readZipFile(t *testing.T, f *zip.File) string {
	t.Helper()
	rc, err := f.Open()
	require.NoError(t, err)
	defer rc.Close()
	content, err := io.ReadAll(rc)
	require.NoError(t, err)
	return string(content)
}

// countingGCS tracks how many objects are open at once.
type countingGCS struct {
	*gcs.MockClient
	open, peak atomic.Int32
}

type countedObject struct {
	io.Reader
	gcs *countingGCS
}

func (o *countedObject) Close() error {
	o.gcs.open.Add(-1)
	return nil
}

func (c *countingGCS) OpenObject(_ context.Context, objectPath string) (io.ReadCloser, error) {
	n := c.open.Add(1)
	for {
		peak := c.peak.Load()
		if n <= peak || c.peak.CompareAndSwap(peak, n) {
			break
		}
	}
	time.Sleep(time.Millisecond)
	return &countedObject{Reader: strings.NewReader(objectPath), gcs: c}, nil
}

func TestDownloadSponsorResumesZipPrefetch(t *testing.T) {
	app := newTestApplication(t)
	expectSponsorView(app)
	fake := &countingGCS{MockClient: &gcs.MockClient{}}
	app.gcsClient = fake

	applicants := make([]store.SponsorApplicant, 30)
	for i := range applicants {
		a := testApplicant()
		a.ID = fmt.Sprintf("%08d-0000-0000-0000-000000000000", i)
		path := fmt.Sprintf("hackathons/x/resumes/%d.pdf", i)
		a.ResumePath = &path
		applicants[i] = a
	}
	app.store.Application.(*storemock.MockApplicationStore).
		On("ListResumesForSponsor", mock.Anything, mock.Anything, 0, sponsorZipPartSize).Return(applicants, nil)

	rr := executeRequest(sponsorRequest(t, "/"), http.HandlerFunc(app.downloadSponsorResumesZipHandler))
	checkResponseCode(t, http.StatusOK, rr.Code)

	body := rr.Body.Bytes()
	zr, err := zip.NewReader(bytes.NewReader(body), int64(len(body)))
	require.NoError(t, err)
	require.Len(t, zr.File, len(applicants))
	for i, f := range zr.File {
		assert.Equal(t, resumeFileName(applicants[i]), f.Name, "entries keep the list order")
		assert.Equal(t, *applicants[i].ResumePath, readZipFile(t, f))
	}
	assert.Zero(t, fake.open.Load(), "every object is closed")
	assert.Greater(t, fake.peak.Load(), int32(1), "objects are opened ahead")
	// The one being written plus the ones opened ahead of it.
	assert.LessOrEqual(t, fake.peak.Load(), int32(sponsorZipPrefetch+1))
}

func TestResumeFileName(t *testing.T) {
	a := testApplicant()
	weird := "../O'Brien"
	a.LastName = &weird
	assert.Equal(t, "O_Brien_Ada_11111111.pdf", resumeFileName(a))

	a.FirstName, a.LastName = nil, nil
	assert.Equal(t, "applicant_11111111.pdf", resumeFileName(a))
}

func TestCSVCell(t *testing.T) {
	cases := map[string]struct {
		in   any
		want string
	}{
		"plain":    {"CS", "CS"},
		"formula":  {"=1+1", "'=1+1"},
		"plus":     {"+1", "'+1"},
		"at":       {"@SUM(A1)", "'@SUM(A1)"},
		"true":     {true, "Yes"},
		"false":    {false, "No"},
		"nil":      {nil, ""},
		"list":     {[]any{"a", "b"}, "a; b"},
		"a number": {float64(3), "3"},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			assert.Equal(t, tc.want, csvCell(tc.in))
		})
	}
}

func TestSponsorConfig(t *testing.T) {
	app := newTestApplication(t)
	expectSponsorView(app)
	expires := time.Now().Add(24 * time.Hour)

	domain := "acme.com"
	req := sponsorRequest(t, "/")
	req = req.WithContext(context.WithValue(req.Context(), sponsorAccessContextKey,
		&store.SponsorAccess{SponsorID: "sp-1", SponsorName: "Acme", SponsorTier: "Gold", Domain: &domain, ExpiresAt: expires}))
	rr := executeRequest(req, http.HandlerFunc(app.getSponsorConfigHandler))
	checkResponseCode(t, http.StatusOK, rr.Code)

	var body struct {
		Data SponsorConfigResponse `json:"data"`
	}
	require.NoError(t, json.NewDecoder(rr.Body).Decode(&body))
	assert.Equal(t, "Acme", body.Data.SponsorName)
	assert.Equal(t, "sp-1", body.Data.SponsorID)
	assert.Equal(t, "Gold", body.Data.SponsorTier)
	assert.Equal(t, "acme.com", body.Data.AccessDomain)
	assert.Empty(t, body.Data.AccessEmail)
	assert.True(t, body.Data.ConsentConfigured)
	ids := []string{}
	for _, f := range body.Data.Fields {
		ids = append(ids, f.ID)
	}
	assert.Equal(t, []string{"major", "level_of_study", "skills", "hackathons_attended"}, ids, "schema order, hidden fields left out")

	t.Run("an email grant reports the email", func(t *testing.T) {
		email := "recruiter@acme.com"
		req := sponsorRequest(t, "/")
		req = req.WithContext(context.WithValue(req.Context(), sponsorAccessContextKey,
			&store.SponsorAccess{SponsorID: "sp-1", SponsorName: "Acme", Email: &email, ExpiresAt: expires}))
		rr := executeRequest(req, http.HandlerFunc(app.getSponsorConfigHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct {
			Data SponsorConfigResponse `json:"data"`
		}
		require.NoError(t, json.NewDecoder(rr.Body).Decode(&body))
		assert.Equal(t, "recruiter@acme.com", body.Data.AccessEmail)
		assert.Empty(t, body.Data.AccessDomain)
	})

	t.Run("a super admin preview has neither", func(t *testing.T) {
		rr := executeRequest(setUserContext(httpGet(t, "/"), newSuperAdminUser()), http.HandlerFunc(app.getSponsorConfigHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct {
			Data SponsorConfigResponse `json:"data"`
		}
		require.NoError(t, json.NewDecoder(rr.Body).Decode(&body))
		assert.Empty(t, body.Data.AccessEmail)
		assert.Empty(t, body.Data.AccessDomain)
		assert.Nil(t, body.Data.ExpiresAt)
	})
}
