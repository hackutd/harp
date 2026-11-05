package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"

	"github.com/hackutd/harp/internal/mailer"
	"github.com/hackutd/harp/internal/store"
	"github.com/hackutd/harp/internal/store/storemock"
)

func withRouteParam(req *http.Request, name, value string) *http.Request {
	rctx := chi.NewRouteContext()
	rctx.URLParams.Add(name, value)
	return req.WithContext(context.WithValue(req.Context(), chi.RouteCtxKey, rctx))
}

func recipient(email string, userID string, alreadySent bool) store.EmailRecipient {
	r := store.EmailRecipient{Email: email, AlreadySent: alreadySent}
	if userID != "" {
		r.UserID = &userID
	}
	return r
}

var campaignTemplate = &store.EmailTemplate{Key: "campaign-1", Name: "RSVP reminder", Subject: "Hi {{.Name}}", HTML: "<p>Hi {{.Name}}</p>"}

func TestEmailAudience(t *testing.T) {
	app := newTestApplication(t)
	sends := app.store.EmailSends.(*storemock.MockEmailSendsStore)

	t.Run("counts who was already sent it and who has no account", func(t *testing.T) {
		recipients := make([]store.EmailRecipient, 0, 30)
		for i := range 30 {
			recipients = append(recipients, recipient(strings.Repeat("a", i+1)+"@example.com", "u", i < 3))
		}
		recipients = append(recipients, recipient("guest@example.com", "", false))
		sends.On("Recipients", mock.Anything, mock.Anything, "campaign-1").Return(recipients, nil).Once()

		body := `{"template_key":"campaign-1","audience":{"mode":"filter","statuses":["accepted"],"checked_in":true}}`
		rr := executeRequest(emailTemplateRequest(http.MethodPost, "", body), http.HandlerFunc(app.emailAudienceHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var resp struct {
			Data EmailAudienceResponse `json:"data"`
		}
		require.NoError(t, json.NewDecoder(rr.Body).Decode(&resp))
		assert.Equal(t, 31, resp.Data.Total)
		assert.Equal(t, 3, resp.Data.AlreadySent)
		assert.Equal(t, 1, resp.Data.WithoutAccount)
		assert.Len(t, resp.Data.Sample, emailAudienceSampleSize)
	})

	for name, body := range map[string]string{
		"empty pasted list": `{"template_key":"c","audience":{"mode":"list"}}`,
		"bad address":       `{"template_key":"c","audience":{"mode":"list","emails":["nope"]}}`,
		"unknown status":    `{"template_key":"c","audience":{"mode":"filter","statuses":["maybe"]}}`,
		"unknown mode":      `{"template_key":"c","audience":{"mode":"everyone"}}`,
	} {
		t.Run(name, func(t *testing.T) {
			rr := executeRequest(emailTemplateRequest(http.MethodPost, "", body), http.HandlerFunc(app.emailAudienceHandler))
			checkResponseCode(t, http.StatusBadRequest, rr.Code)
		})
	}
	sends.AssertNumberOfCalls(t, "Recipients", 1)
}

func TestSendEmail(t *testing.T) {
	sendRequest := func(body string) *http.Request {
		return emailTemplateRequest(http.MethodPost, "", body)
	}
	const campaignBody = `{"template_key":"campaign-1","audience":{"mode":"filter","roles":["hacker"]},"skip_already_sent":true}`

	t.Run("sends the saved template to everyone not already sent it", func(t *testing.T) {
		app := newTestApplication(t)
		templates := app.store.EmailTemplates.(*storemock.MockEmailTemplatesStore)
		sends := app.store.EmailSends.(*storemock.MockEmailSendsStore)
		m := app.mailer.(*mailer.MockClient)

		ada := "Ada"
		fresh := recipient("ada@example.com", "u1", false)
		fresh.FirstName = &ada
		templates.On("Get", mock.Anything, "campaign-1").Return(campaignTemplate, nil)
		sends.On("Recipients", mock.Anything, mock.Anything, "campaign-1").Return([]store.EmailRecipient{
			fresh, recipient("bob@example.com", "u2", true), recipient("guest@example.com", "", false),
		}, nil)
		sends.On("Create", mock.Anything, mock.AnythingOfType("*store.EmailSend"), "superadmin-1", mock.MatchedBy(func(rs []store.EmailRecipient) bool {
			return len(rs) == 2 && rs[0].Email == "ada@example.com" && rs[1].Email == "guest@example.com"
		})).Run(func(args mock.Arguments) { args.Get(1).(*store.EmailSend).ID = "send-1" }).Return(nil)
		// The QR the email attaches is the same signed link the Scan tab shows.
		m.On("SendTemplate", "ada@example.com", "Ada", mock.MatchedBy(func(t mailer.Template) bool { return t.Unsubscribe }), mock.MatchedBy(func(d mailer.TemplateData) bool {
			return d.UserID == "u1" && d.QRCode == app.personCode("u1")
		})).Return(nil)
		// No first name: the template still greets "there", but the To line
		// must carry no name rather than "there <guest@example.com>".
		m.On("SendTemplate", "guest@example.com", "", mock.Anything, mock.MatchedBy(func(d mailer.TemplateData) bool { return d.Name == emailRecipientFallbackName })).Return(errors.New("bounced"))
		sends.On("MarkRecipient", mock.Anything, "send-1", "ada@example.com", nil).Return(nil)
		sends.On("MarkRecipient", mock.Anything, "send-1", "guest@example.com", mock.Anything).Return(nil)
		sends.On("Finish", mock.Anything, "send-1").Return(nil)

		rr := executeRequest(sendRequest(campaignBody), http.HandlerFunc(app.sendEmailHandler))
		checkResponseCode(t, http.StatusAccepted, rr.Code)
		app.backgroundJobs.Wait()

		var resp struct {
			Data SendEmailResponse `json:"data"`
		}
		require.NoError(t, json.NewDecoder(rr.Body).Decode(&resp))
		assert.Equal(t, SendEmailResponse{SendID: "send-1", Queued: 2, Skipped: 1}, resp.Data)
		m.AssertExpectations(t)
		sends.AssertExpectations(t)
		assert.False(t, app.emailSendInFlight.Load())
	})

	t.Run("refuses while another send is running", func(t *testing.T) {
		app := newTestApplication(t)
		app.store.EmailTemplates.(*storemock.MockEmailTemplatesStore).On("Get", mock.Anything, "campaign-1").Return(campaignTemplate, nil)
		app.emailSendInFlight.Store(true)

		rr := executeRequest(sendRequest(campaignBody), http.HandlerFunc(app.sendEmailHandler))
		checkResponseCode(t, http.StatusConflict, rr.Code)
		app.store.EmailSends.(*storemock.MockEmailSendsStore).AssertNotCalled(t, "Recipients", mock.Anything, mock.Anything, mock.Anything)
	})

	t.Run("refuses decision and sign-in templates", func(t *testing.T) {
		app := newTestApplication(t)
		for _, key := range []string{mailer.KeyDecisionAccepted, mailer.KeyMagicLink, mailer.KeyWalkInQueued} {
			rr := executeRequest(sendRequest(`{"template_key":"`+key+`","audience":{"mode":"filter"}}`), http.HandlerFunc(app.sendEmailHandler))
			checkResponseCode(t, http.StatusBadRequest, rr.Code)
		}
	})

	t.Run("refuses an audience nobody is left in, and frees the slot", func(t *testing.T) {
		app := newTestApplication(t)
		app.store.EmailTemplates.(*storemock.MockEmailTemplatesStore).On("Get", mock.Anything, "campaign-1").Return(campaignTemplate, nil)
		app.store.EmailSends.(*storemock.MockEmailSendsStore).On("Recipients", mock.Anything, mock.Anything, "campaign-1").
			Return([]store.EmailRecipient{recipient("bob@example.com", "u2", true)}, nil)

		rr := executeRequest(sendRequest(campaignBody), http.HandlerFunc(app.sendEmailHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
		assert.False(t, app.emailSendInFlight.Load())
	})

	t.Run("QR codes only go to people with an account", func(t *testing.T) {
		app := newTestApplication(t)
		app.store.EmailTemplates.(*storemock.MockEmailTemplatesStore).On("Get", mock.Anything, mailer.KeyQR).Return(nil, store.ErrNotFound)
		app.store.EmailSends.(*storemock.MockEmailSendsStore).On("Recipients", mock.Anything, mock.Anything, mailer.KeyQR).
			Return([]store.EmailRecipient{recipient("guest@example.com", "", false)}, nil)

		rr := executeRequest(sendRequest(`{"template_key":"qr_email","audience":{"mode":"list","emails":["guest@example.com"]}}`), http.HandlerFunc(app.sendEmailHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
		assert.Contains(t, rr.Body.String(), "account")
	})

	t.Run("missing campaign is 404", func(t *testing.T) {
		app := newTestApplication(t)
		app.store.EmailTemplates.(*storemock.MockEmailTemplatesStore).On("Get", mock.Anything, "gone").Return(nil, store.ErrNotFound)

		rr := executeRequest(sendRequest(`{"template_key":"gone","audience":{"mode":"filter"}}`), http.HandlerFunc(app.sendEmailHandler))
		checkResponseCode(t, http.StatusNotFound, rr.Code)
	})
}

func TestExportEmailAudience(t *testing.T) {
	app := newTestApplication(t)
	sends := app.store.EmailSends.(*storemock.MockEmailSendsStore)
	grace := "Grace"
	exported := recipient("grace@example.com", "u1", false)
	exported.FirstName = &grace
	sends.On("Recipients", mock.Anything, mock.Anything, "").Return([]store.EmailRecipient{exported, recipient("=cmd@example.com", "u2", false)}, nil).Once()

	exportRequest := func(audience string) *http.Request {
		req, _ := http.NewRequest(http.MethodGet, "/?audience="+url.QueryEscape(audience), nil)
		return setUserContext(req, newSuperAdminUser())
	}

	rr := executeRequest(exportRequest(`{"mode":"filter","rsvp":["confirmed"]}`), http.HandlerFunc(app.exportEmailAudienceHandler))
	checkResponseCode(t, http.StatusOK, rr.Code)
	assert.Equal(t, "Email,First name\ngrace@example.com,Grace\n'=cmd@example.com,\n", rr.Body.String())

	for _, audience := range []string{`{"mode":"list","emails":["a@example.com"]}`, `not json`} {
		rr = executeRequest(exportRequest(audience), http.HandlerFunc(app.exportEmailAudienceHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	}
}

func TestListEmailSendFailures(t *testing.T) {
	app := newTestApplication(t)
	const sendID = "6f1c8f8e-4b1f-4f7a-9a43-2f6f7d2d2c11"
	app.store.EmailSends.(*storemock.MockEmailSendsStore).On("ListFailures", mock.Anything, sendID).
		Return([]store.EmailSendFailure{{Email: "a@example.com", Error: "bounced"}}, nil)

	req, _ := http.NewRequest(http.MethodGet, "/", nil)
	req = withRouteParam(setUserContext(req, newSuperAdminUser()), "sendID", sendID)
	rr := executeRequest(req, http.HandlerFunc(app.listEmailSendFailuresHandler))
	checkResponseCode(t, http.StatusOK, rr.Code)
	assert.Contains(t, rr.Body.String(), "bounced")

	req, _ = http.NewRequest(http.MethodGet, "/", nil)
	req = withRouteParam(setUserContext(req, newSuperAdminUser()), "sendID", "not-a-uuid")
	rr = executeRequest(req, http.HandlerFunc(app.listEmailSendFailuresHandler))
	checkResponseCode(t, http.StatusBadRequest, rr.Code)
}
