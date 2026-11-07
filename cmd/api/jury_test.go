package main

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"

	"github.com/hackutd/harp/internal/mailer"
	"github.com/hackutd/harp/internal/store"
	"github.com/hackutd/harp/internal/store/storemock"
)

func TestParseJuryCSV(t *testing.T) {
	t.Run("reads every member column, skipping blanks and repeats", func(t *testing.T) {
		csv := "\ufeffTable,Project,Devpost,Member 1 Name,Member 2 Name,Member 3 Name,Member 1 Email,Member 2 Email,Member 3 Email\r\n" +
			`1,"Bots, Inc",https://devpost.com/1,Ada Lovelace,Bob,,ADA@Example.com,bob@example.com,` + "\r\n" +
			"2,Solo,,Cy,,,cy@example.com,,\r\n" +
			",Untabled,,Dee,,,dee@example.com,,\r\n" +
			"3,Twice,,Ada,Ada,,ada@example.com,ada@example.com,\r\n"

		rows, err := parseJuryCSV(csv)
		require.NoError(t, err)
		assert.ElementsMatch(t, []store.JuryTable{
			{Table: "1", Email: "ada@example.com", Name: "Ada Lovelace", Project: "Bots, Inc", DevpostURL: "https://devpost.com/1"},
			{Table: "1", Email: "bob@example.com", Name: "Bob", Project: "Bots, Inc", DevpostURL: "https://devpost.com/1"},
			{Table: "2", Email: "cy@example.com", Name: "Cy", Project: "Solo"},
			{Table: "3", Email: "ada@example.com", Name: "Ada", Project: "Twice"},
		}, rows)
	})

	for name, csv := range map[string]string{
		"no table column":  "Project,Member 1 Email\nX,a@example.com\n",
		"no member column": "Table,Project\n1,X\n",
		"a bad email":      "Table,Member 1 Email\n1,not-an-email\n",
		"nobody at tables": "Table,Member 1 Email\n1,\n",
		"empty":            "",
	} {
		t.Run("refuses "+name, func(t *testing.T) {
			_, err := parseJuryCSV(csv)
			assert.Error(t, err)
		})
	}
}

func TestImportJury(t *testing.T) {
	const csv = "Table,Project,Member 1 Name,Member 2 Name,Member 1 Email,Member 2 Email\n12,Bots,Ada Lovelace,Guest Person,ada@example.com,guest@example.com\n"
	body := func(dryRun bool) string {
		b, _ := json.Marshal(JuryImportPayload{CSV: csv, DryRun: dryRun})
		return string(b)
	}
	added := []store.JuryTable{
		{Table: "12", Email: "ada@example.com", Name: "Ada Lovelace", Project: "Bots"},
		{Table: "12", Email: "guest@example.com", Name: "Guest Person", Project: "Bots"},
	}
	report := store.JuryReport{Tables: 1, People: 2, Matched: 1, Unmatched: []store.JuryTable{added[1]}}

	t.Run("a dry run only reports", func(t *testing.T) {
		app := newTestApplication(t)
		jury := app.store.Jury.(*storemock.MockJuryStore)
		jury.On("Import", mock.Anything, mock.Anything, true).Return(&store.JuryImport{Report: report, Added: added}, nil).Once()

		rr := executeRequest(emailTemplateRequest(http.MethodPost, "", body(true)), http.HandlerFunc(app.importJuryHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)

		var resp struct {
			Data JuryImportResponse `json:"data"`
		}
		require.NoError(t, json.NewDecoder(rr.Body).Decode(&resp))
		assert.Equal(t, JuryImportResponse{Report: report, ToNotify: 2}, resp.Data)
		app.store.EmailSends.(*storemock.MockEmailSendsStore).AssertNotCalled(t, "Create", mock.Anything, mock.Anything, mock.Anything, mock.Anything)
		assert.False(t, app.emailSendInFlight.Load())
	})

	t.Run("emails everyone it adds and notifies those with an account", func(t *testing.T) {
		app := newTestApplication(t)
		jury := app.store.Jury.(*storemock.MockJuryStore)
		sends := app.store.EmailSends.(*storemock.MockEmailSendsStore)
		notes := app.store.UserNotifications.(*storemock.MockUserNotificationsStore)
		m := app.mailer.(*mailer.MockClient)

		app.store.EmailTemplates.(*storemock.MockEmailTemplatesStore).On("Get", mock.Anything, mailer.KeyJuryTable).Return(nil, store.ErrNotFound)
		jury.On("Import", mock.Anything, mock.MatchedBy(func(rows []store.JuryTable) bool { return len(rows) == 2 }), false).
			Return(&store.JuryImport{Report: report, Added: added}, nil).Once()
		ada := "Ada"
		matched := recipient("Ada@example.com", "u1", false)
		matched.FirstName = &ada
		sends.On("Recipients", mock.Anything, store.EmailAudience{Mode: store.AudienceModeList, Emails: []string{"ada@example.com", "guest@example.com"}}, mailer.KeyJuryTable).
			Return([]store.EmailRecipient{matched, recipient("guest@example.com", "", false)}, nil)
		sends.On("Create", mock.Anything, mock.AnythingOfType("*store.EmailSend"), "superadmin-1", mock.Anything).
			Run(func(args mock.Arguments) { args.Get(1).(*store.EmailSend).ID = "send-1" }).Return(nil)
		notes.On("Create", mock.Anything, mock.MatchedBy(func(n *store.UserNotification) bool {
			return n.UserID == "u1" && n.Body == "You're at table 12. Set up your project there for judging."
		})).Return(nil).Once()
		hasTable := mock.MatchedBy(func(d mailer.TemplateData) bool {
			return len(d.Tables) == 1 && d.Tables[0] == mailer.JuryTableLine{Number: "12", Project: "Bots"}
		})
		m.On("SendTemplate", "Ada@example.com", "Ada", mock.Anything, hasTable).Return(nil).Once()
		// No account: the greeting comes from the jury's CSV.
		m.On("SendTemplate", "guest@example.com", "Guest", mock.Anything, hasTable).Return(nil).Once()
		sends.On("MarkRecipient", mock.Anything, "send-1", mock.Anything, nil).Return(nil)
		sends.On("Finish", mock.Anything, "send-1").Return(nil)

		rr := executeRequest(emailTemplateRequest(http.MethodPost, "", body(false)), http.HandlerFunc(app.importJuryHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)
		app.backgroundJobs.Wait()

		var resp struct {
			Data JuryImportResponse `json:"data"`
		}
		require.NoError(t, json.NewDecoder(rr.Body).Decode(&resp))
		assert.Equal(t, JuryImportResponse{Report: report, ToNotify: 2, SendID: "send-1"}, resp.Data)
		m.AssertExpectations(t)
		sends.AssertExpectations(t)
		notes.AssertExpectations(t)
		assert.False(t, app.emailSendInFlight.Load())
	})

	t.Run("an import that changes nobody sends nothing", func(t *testing.T) {
		app := newTestApplication(t)
		app.store.EmailTemplates.(*storemock.MockEmailTemplatesStore).On("Get", mock.Anything, mailer.KeyJuryTable).Return(nil, store.ErrNotFound)
		app.store.Jury.(*storemock.MockJuryStore).On("Import", mock.Anything, mock.Anything, false).
			Return(&store.JuryImport{Report: report, Added: []store.JuryTable{}}, nil).Once()

		rr := executeRequest(emailTemplateRequest(http.MethodPost, "", body(false)), http.HandlerFunc(app.importJuryHandler))
		checkResponseCode(t, http.StatusOK, rr.Code)
		app.store.EmailSends.(*storemock.MockEmailSendsStore).AssertNotCalled(t, "Recipients", mock.Anything, mock.Anything, mock.Anything)
		assert.False(t, app.emailSendInFlight.Load())
	})

	t.Run("refuses while another send is running", func(t *testing.T) {
		app := newTestApplication(t)
		app.emailSendInFlight.Store(true)

		rr := executeRequest(emailTemplateRequest(http.MethodPost, "", body(false)), http.HandlerFunc(app.importJuryHandler))
		checkResponseCode(t, http.StatusConflict, rr.Code)
		app.store.Jury.(*storemock.MockJuryStore).AssertNotCalled(t, "Import", mock.Anything, mock.Anything, mock.Anything)
	})

	t.Run("refuses a CSV it can't read", func(t *testing.T) {
		app := newTestApplication(t)
		b, _ := json.Marshal(JuryImportPayload{CSV: "Project\nX\n"})

		rr := executeRequest(emailTemplateRequest(http.MethodPost, "", string(b)), http.HandlerFunc(app.importJuryHandler))
		checkResponseCode(t, http.StatusBadRequest, rr.Code)
	})
}
