package main

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"

	"github.com/hackutd/harp/internal/gcs"
	"github.com/hackutd/harp/internal/mailer"
	"github.com/hackutd/harp/internal/store"
	"github.com/hackutd/harp/internal/store/storemock"
)

const testAttachmentID = "0123456789abcdef0123456789abcdef"

func TestEmailImageUploadURL(t *testing.T) {
	app := newTestApplication(t)
	app.config.frontendURL = "https://portal.test/"
	storage := app.gcsClient.(*gcs.MockClient)
	storage.On("GenerateImageUploadURL", mock.Anything, mock.MatchedBy(func(p string) bool {
		return regexp.MustCompile(`^email-assets/[0-9a-f]{32}\.png$`).MatchString(p)
	}), "image/png").Return("https://storage.test/put", nil).Once()

	rr := executeRequest(emailTemplateRequest(http.MethodPost, "", `{"content_type":"image/png"}`), http.HandlerFunc(app.emailImageUploadURLHandler))
	checkResponseCode(t, http.StatusOK, rr.Code)
	var resp struct {
		Data EmailImageUploadResponse `json:"data"`
	}
	require.NoError(t, json.NewDecoder(rr.Body).Decode(&resp))
	assert.Equal(t, "https://storage.test/put", resp.Data.UploadURL)
	assert.Regexp(t, `^https://portal\.test/v1/public/email/assets/[0-9a-f]{32}\.png$`, resp.Data.URL)

	// WebP is refused: Outlook for Windows can't show it.
	rr = executeRequest(emailTemplateRequest(http.MethodPost, "", `{"content_type":"image/webp"}`), http.HandlerFunc(app.emailImageUploadURLHandler))
	checkResponseCode(t, http.StatusBadRequest, rr.Code)

	app.gcsClient = nil
	rr = executeRequest(emailTemplateRequest(http.MethodPost, "", `{"content_type":"image/png"}`), http.HandlerFunc(app.emailImageUploadURLHandler))
	checkResponseCode(t, http.StatusServiceUnavailable, rr.Code)
}

func TestEmailAttachmentUploadURL(t *testing.T) {
	app := newTestApplication(t)
	storage := app.gcsClient.(*gcs.MockClient)
	storage.On("GenerateUploadURL", mock.Anything, mock.MatchedBy(func(p string) bool {
		return regexp.MustCompile(`^email-attachments/[0-9a-f]{32}\.pdf$`).MatchString(p)
	})).Return("https://storage.test/put", nil)

	rr := executeRequest(emailTemplateRequest(http.MethodPost, "", `{"filename":" Travel info "}`), http.HandlerFunc(app.emailAttachmentUploadURLHandler))
	checkResponseCode(t, http.StatusOK, rr.Code)
	var resp struct {
		Data EmailAttachmentUploadResponse `json:"data"`
	}
	require.NoError(t, json.NewDecoder(rr.Body).Decode(&resp))
	assert.Equal(t, "Travel info.pdf", resp.Data.Attachment.Filename)
	assert.Len(t, resp.Data.Attachment.ID, 32)

	for _, name := range []string{`../etc.pdf`, "a\r\nBcc: x.pdf", `say "hi".pdf`, `   `} {
		rr = executeRequest(emailTemplateRequest(http.MethodPost, "", `{"filename":`+jsonString(name)+`}`), http.HandlerFunc(app.emailAttachmentUploadURLHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	}
}

func jsonString(s string) string {
	b, _ := json.Marshal(s)
	return string(b)
}

func TestGetEmailAsset(t *testing.T) {
	app := newTestApplication(t)
	storage := app.gcsClient.(*gcs.MockClient)
	const id = "0123456789abcdef0123456789abcdef.png"
	storage.On("OpenObject", mock.Anything, "email-assets/"+id).Return(io.NopCloser(strings.NewReader("png-bytes")), nil).Once()
	storage.On("OpenObject", mock.Anything, "email-assets/ffffffffffffffffffffffffffffffff.gif").Return(nil, gcs.ErrObjectNotExist).Once()

	get := func(assetID string) *http.Response {
		req, _ := http.NewRequest(http.MethodGet, "/", nil)
		return executeRequest(withRouteParam(req, "assetID", assetID), http.HandlerFunc(app.getEmailAssetHandler)).Result()
	}

	res := get(id)
	assert.Equal(t, http.StatusOK, res.StatusCode)
	assert.Equal(t, "image/png", res.Header.Get("Content-Type"))
	assert.Contains(t, res.Header.Get("Cache-Control"), "immutable")
	body, _ := io.ReadAll(res.Body)
	assert.Equal(t, "png-bytes", string(body))

	assert.Equal(t, http.StatusNotFound, get("ffffffffffffffffffffffffffffffff.gif").StatusCode)
	for _, bad := range []string{"../resumes/x.pdf", "0123456789abcdef0123456789abcdef.svg", "short.png"} {
		assert.Equal(t, http.StatusNotFound, get(bad).StatusCode, bad)
	}
	storage.AssertNumberOfCalls(t, "OpenObject", 2)
}

func TestSaveEmailTemplateAttachments(t *testing.T) {
	attachment := `{"id":"` + testAttachmentID + `","filename":"Travel.pdf"}`
	body := func(attachments ...string) string {
		return `{"name":"n","subject":"s","html":"<p>hi</p>","attachments":[` + strings.Join(attachments, ",") + `]}`
	}

	t.Run("saves uploaded attachments", func(t *testing.T) {
		app := newTestApplication(t)
		previewWith(app)
		app.gcsClient.(*gcs.MockClient).On("ObjectExists", mock.Anything, "email-attachments/"+testAttachmentID+".pdf").Return(true, nil)
		app.store.EmailTemplates.(*storemock.MockEmailTemplatesStore).On("Save", mock.Anything, mock.MatchedBy(func(tmpl *store.EmailTemplate) bool {
			return len(tmpl.Attachments) == 1 && tmpl.Attachments[0].Filename == "Travel.pdf"
		}), false, "superadmin-1").Return(nil).Once()

		rr := executeRequest(emailTemplateRequest(http.MethodPut, "campaign-1", body(attachment)), http.HandlerFunc(app.saveEmailTemplateHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)
	})

	t.Run("refuses one that never finished uploading", func(t *testing.T) {
		app := newTestApplication(t)
		previewWith(app)
		app.gcsClient.(*gcs.MockClient).On("ObjectExists", mock.Anything, mock.Anything).Return(false, nil)

		rr := executeRequest(emailTemplateRequest(http.MethodPut, "campaign-1", body(attachment)), http.HandlerFunc(app.saveEmailTemplateHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
		assert.Contains(t, rr.Body.String(), "Travel.pdf")
	})

	t.Run("refuses more than the limit and malformed IDs", func(t *testing.T) {
		app := newTestApplication(t)
		previewWith(app)
		for _, b := range []string{
			body(attachment, attachment, attachment, attachment),
			body(`{"id":"../../resumes/x","filename":"x.pdf"}`),
		} {
			rr := executeRequest(emailTemplateRequest(http.MethodPut, "campaign-1", b), http.HandlerFunc(app.saveEmailTemplateHandler))
			checkResponseCode(t, http.StatusBadRequest, rr.Code)
		}
		app.gcsClient.(*gcs.MockClient).AssertNotCalled(t, "ObjectExists", mock.Anything, mock.Anything)
	})
}

func TestEmailAttachmentFilesCached(t *testing.T) {
	app := newTestApplication(t)
	storage := app.gcsClient.(*gcs.MockClient)
	storage.On("OpenObject", mock.Anything, "email-attachments/"+testAttachmentID+".pdf").
		Return(io.NopCloser(strings.NewReader("%PDF")), nil).Once()
	attachments := store.EmailAttachments{{ID: testAttachmentID, Filename: "Travel.pdf"}}

	for range 2 {
		files, err := app.emailAttachmentFiles(t.Context(), attachments)
		require.NoError(t, err)
		assert.Equal(t, []mailer.Attachment{{Filename: "Travel.pdf", ContentType: "application/pdf", Content: []byte("%PDF")}}, files)
	}
	storage.AssertNumberOfCalls(t, "OpenObject", 1)

	// A file storage can't open fails the send rather than dropping the file.
	storage.On("OpenObject", mock.Anything, mock.Anything).Return(nil, errors.New("down"))
	_, err := app.emailAttachmentFiles(t.Context(), store.EmailAttachments{{ID: strings.Repeat("e", 32), Filename: "x.pdf"}})
	assert.Error(t, err)
}

func TestSendTestEmailWithAttachments(t *testing.T) {
	app := newTestApplication(t)
	m := previewWith(app)
	storage := app.gcsClient.(*gcs.MockClient)
	storage.On("ObjectExists", mock.Anything, mock.Anything).Return(true, nil)
	storage.On("OpenObject", mock.Anything, mock.Anything).Return(io.NopCloser(strings.NewReader("%PDF")), nil)
	app.store.Application.(*storemock.MockApplicationStore).On("GetByUserID", mock.Anything, "superadmin-1").Return(nil, store.ErrNotFound)
	m.On("SendTemplate", "superadmin@test.com", "Alex", mock.MatchedBy(func(tmpl mailer.Template) bool {
		return len(tmpl.Attachments) == 1 && string(tmpl.Attachments[0].Content) == "%PDF"
	}), mock.Anything).Return(nil).Once()

	body := `{"key":"campaign-1","subject":"s","html":"<p>hi</p>","attachments":[{"id":"` + testAttachmentID + `","filename":"Travel.pdf"}]}`
	rr := executeRequest(emailTemplateRequest(http.MethodPost, "", body), http.HandlerFunc(app.sendTestEmailHandler))
	checkResponseCode(t, http.StatusOK, rr.Code)
	m.AssertExpectations(t)
}

func TestMailerTemplateUnsubscribe(t *testing.T) {
	app := newTestApplication(t)
	// Only custom emails honor unsubscribes; built-ins, the QR code included,
	// always go out.
	for key, want := range map[string]bool{"campaign-1": true, mailer.KeyQR: false, mailer.KeyMagicLink: false} {
		tmpl, err := app.mailerTemplate(t.Context(), store.EmailTemplate{Key: key})
		require.NoError(t, err)
		assert.Equal(t, want, tmpl.Unsubscribe, key)
	}
}
