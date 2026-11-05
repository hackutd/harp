package main

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"

	"github.com/hackutd/harp/internal/mailer"
	"github.com/hackutd/harp/internal/store"
	"github.com/hackutd/harp/internal/store/storemock"
)

func emailTemplateRequest(method, key, body string) *http.Request {
	req, _ := http.NewRequest(method, "/", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req = setUserContext(req, newSuperAdminUser())
	rctx := chi.NewRouteContext()
	rctx.URLParams.Add("key", key)
	return req.WithContext(context.WithValue(req.Context(), chi.RouteCtxKey, rctx))
}

// renderingMailer previews by rendering for real, so the rules in
// mailer.Check see the HTML a send would.
type renderingMailer struct{ *mailer.MockClient }

func (renderingMailer) Preview(t mailer.Template, data mailer.TemplateData) (string, string, error) {
	return mailer.Render(t, data)
}

func previewWith(app *application) *mailer.MockClient {
	m := app.mailer.(*mailer.MockClient)
	app.mailer = renderingMailer{m}
	return m
}

func TestListEmailTemplates(t *testing.T) {
	app := newTestApplication(t)
	templates := app.store.EmailTemplates.(*storemock.MockEmailTemplatesStore)
	now := time.Now()
	templates.On("List", mock.Anything).Return([]store.EmailTemplate{
		{Key: mailer.KeyDecisionRejected, Name: "Rejected", UpdatedAt: now},
		{Key: "campaign-1", Name: "RSVP reminder", UpdatedAt: now},
	}, nil)

	rr := executeRequest(emailTemplateRequest(http.MethodGet, "", ""), http.HandlerFunc(app.listEmailTemplatesHandler))
	checkResponseCode(t, http.StatusOK, rr.Code)

	var body struct {
		Data EmailTemplateListResponse `json:"data"`
	}
	require.NoError(t, json.NewDecoder(rr.Body).Decode(&body))
	got := body.Data.Templates
	require.Len(t, got, len(mailer.Builtins)+1)
	for _, s := range got {
		assert.Equal(t, s.Key == mailer.KeyDecisionRejected || s.Key == "campaign-1", s.Customized, s.Key)
	}
	assert.Equal(t, "campaign-1", got[len(got)-1].Key)
	assert.Equal(t, mailer.KindCampaign, got[len(got)-1].Kind)
}

func TestGetEmailTemplate(t *testing.T) {
	app := newTestApplication(t)
	templates := app.store.EmailTemplates.(*storemock.MockEmailTemplatesStore)

	t.Run("unedited built-in returns its default", func(t *testing.T) {
		templates.On("Get", mock.Anything, mailer.KeyQR).Return(nil, store.ErrNotFound).Once()
		rr := executeRequest(emailTemplateRequest(http.MethodGet, mailer.KeyQR, ""), http.HandlerFunc(app.getEmailTemplateHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var body struct {
			Data EmailTemplateResponse `json:"data"`
		}
		require.NoError(t, json.NewDecoder(rr.Body).Decode(&body))
		assert.False(t, body.Data.Customized)
		assert.True(t, body.Data.Template.AttachQR)
		require.NotNil(t, body.Data.Default)
		assert.Equal(t, body.Data.Default.HTML, body.Data.Template.HTML)
	})

	t.Run("unknown campaign is 404", func(t *testing.T) {
		templates.On("Get", mock.Anything, "nope").Return(nil, store.ErrNotFound).Once()
		rr := executeRequest(emailTemplateRequest(http.MethodGet, "nope", ""), http.HandlerFunc(app.getEmailTemplateHandler))
		checkResponseCode(t, http.StatusNotFound, rr.Code)
	})
}

func TestSaveEmailTemplate(t *testing.T) {
	app := newTestApplication(t)
	templates := app.store.EmailTemplates.(*storemock.MockEmailTemplatesStore)
	previewWith(app)

	t.Run("built-in keeps its name and is upserted", func(t *testing.T) {
		templates.On("Save", mock.Anything, mock.MatchedBy(func(tmpl *store.EmailTemplate) bool {
			return tmpl.Key == mailer.KeyDecisionAccepted && tmpl.Name == "Accepted" && tmpl.ReplyTo == "hi@example.com"
		}), true, "superadmin-1").Return(nil).Once()

		body := `{"name":"ignored","subject":"Hi {{.Name}}","html":"<p>{{.Name}}</p>","reply_to":"hi@example.com"}`
		rr := executeRequest(emailTemplateRequest(http.MethodPut, mailer.KeyDecisionAccepted, body), http.HandlerFunc(app.saveEmailTemplateHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)
		templates.AssertExpectations(t)
	})

	refused := map[string]struct{ key, body string }{
		"template that doesn't render":   {mailer.KeyDecisionAccepted, `{"subject":"s","html":"{{.Missing}}"}`},
		"sign-in email without its link": {mailer.KeyMagicLink, `{"subject":"s","html":"<p>{{.Email}}</p>"}`},
		"QR email without the QR":        {mailer.KeyQR, `{"subject":"s","html":"<p>hi</p>"}`},
		"two-line from name":             {mailer.KeyQR, `{"subject":"s","html":"<p>hi</p>","attach_qr":true,"from_name":"a\nBcc: x"}`},
		"campaign without a name":        {"campaign-1", `{"subject":"s","html":"<p>hi</p>"}`},
		"bad reply-to":                   {"campaign-1", `{"name":"n","subject":"s","html":"h","reply_to":"nope"}`},
	}
	for name, tt := range refused {
		t.Run(name, func(t *testing.T) {
			rr := executeRequest(emailTemplateRequest(http.MethodPut, tt.key, tt.body), http.HandlerFunc(app.saveEmailTemplateHandler))
			checkResponseCode(t, http.StatusBadRequest, rr.Code)
		})
	}

	t.Run("missing campaign is 404", func(t *testing.T) {
		templates.On("Save", mock.Anything, mock.Anything, false, "superadmin-1").Return(store.ErrNotFound).Once()
		rr := executeRequest(emailTemplateRequest(http.MethodPut, "gone", `{"name":"n","subject":"s","html":"h"}`), http.HandlerFunc(app.saveEmailTemplateHandler))
		checkResponseCode(t, http.StatusNotFound, rr.Code)
	})
}

func TestCreateEmailTemplate(t *testing.T) {
	app := newTestApplication(t)
	templates := app.store.EmailTemplates.(*storemock.MockEmailTemplatesStore)
	templates.On("Save", mock.Anything, mock.MatchedBy(func(tmpl *store.EmailTemplate) bool {
		return tmpl.Key == "" && tmpl.Name == "RSVP reminder" && tmpl.HTML == mailer.CampaignStarter.HTML
	}), false, "superadmin-1").Return(nil).Run(func(args mock.Arguments) {
		args.Get(1).(*store.EmailTemplate).Key = "campaign-1"
	}).Once()

	rr := executeRequest(emailTemplateRequest(http.MethodPost, "", `{"name":"  RSVP reminder "}`), http.HandlerFunc(app.createEmailTemplateHandler))
	checkResponseCode(t, http.StatusCreated, rr.Code)
	assert.Contains(t, rr.Body.String(), `"key":"campaign-1"`)

	rr = executeRequest(emailTemplateRequest(http.MethodPost, "", `{"name":"  "}`), http.HandlerFunc(app.createEmailTemplateHandler))
	checkResponseCode(t, http.StatusBadRequest, rr.Code)
}

func TestDeleteEmailTemplate(t *testing.T) {
	app := newTestApplication(t)
	templates := app.store.EmailTemplates.(*storemock.MockEmailTemplatesStore)
	templates.On("Delete", mock.Anything, "campaign-1").Return(nil).Once()

	rr := executeRequest(emailTemplateRequest(http.MethodDelete, "campaign-1", ""), http.HandlerFunc(app.deleteEmailTemplateHandler))
	checkResponseCode(t, http.StatusNoContent, rr.Code)

	rr = executeRequest(emailTemplateRequest(http.MethodDelete, mailer.KeyMagicLink, ""), http.HandlerFunc(app.deleteEmailTemplateHandler))
	checkResponseCode(t, http.StatusBadRequest, rr.Code)
	templates.AssertNotCalled(t, "Delete", mock.Anything, mailer.KeyMagicLink)
}

func TestPreviewEmail(t *testing.T) {
	app := newTestApplication(t)
	previewWith(app)
	app.store.Application.(*storemock.MockApplicationStore).On("GetByUserID", mock.Anything, "superadmin-1").Return(nil, store.ErrNotFound)

	decode := func(t *testing.T, body string) EmailPreviewResponse {
		rr := executeRequest(emailTemplateRequest(http.MethodPost, "", body), http.HandlerFunc(app.previewEmailHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)
		var resp struct {
			Data EmailPreviewResponse `json:"data"`
		}
		require.NoError(t, json.NewDecoder(rr.Body).Decode(&resp))
		return resp.Data
	}

	got := decode(t, `{"key":"decision_accepted","subject":"Hi {{.Name}}","html":"<img src=\"cid:zero-day-banner.jpg\">"}`)
	assert.Equal(t, "Hi Alex", got.Subject)
	assert.Equal(t, `<img src="`+emailBannerPath+`">`, got.HTML)
	assert.Empty(t, got.Problem)

	got = decode(t, `{"key":"decision_accepted","subject":"s","html":"{{.Missing}"}`)
	assert.NotEmpty(t, got.Problem)
	assert.Empty(t, got.HTML)

	got = decode(t, `{"key":"magic_link","subject":"s","html":"<p>hi</p>"}`)
	assert.Contains(t, got.Problem, "MagicLink")
	assert.Equal(t, "<p>hi</p>", got.HTML)
}

func TestSendTestEmail(t *testing.T) {
	app := newTestApplication(t)
	m := previewWith(app)
	app.store.Application.(*storemock.MockApplicationStore).On("GetByUserID", mock.Anything, "superadmin-1").
		Return(&store.Application{Responses: json.RawMessage(`{"first_name":" Ada "}`)}, nil)
	m.On("SendTemplate", "superadmin@test.com", "Ada", mock.MatchedBy(func(t mailer.Template) bool { return t.Unsubscribe }),
		mock.MatchedBy(func(d mailer.TemplateData) bool { return d.UserID == "superadmin-1" && d.Name == "Ada" })).Return(nil).Once()

	rr := executeRequest(emailTemplateRequest(http.MethodPost, "", `{"key":"campaign-1","subject":"s","html":"<p>{{.Name}}</p>"}`), http.HandlerFunc(app.sendTestEmailHandler))
	checkResponseCode(t, http.StatusOK, rr.Code)
	assert.Contains(t, rr.Body.String(), `"sent_to":"superadmin@test.com"`)

	rr = executeRequest(emailTemplateRequest(http.MethodPost, "", `{"key":"magic_link","subject":"s","html":"<p>hi</p>"}`), http.HandlerFunc(app.sendTestEmailHandler))
	checkResponseCode(t, http.StatusBadRequest, rr.Code)
	m.AssertNumberOfCalls(t, "SendTemplate", 1)
}
