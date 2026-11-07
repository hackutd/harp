package main

import (
	"context"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/hackutd/harp/internal/mailer"
	"github.com/hackutd/harp/internal/store"
)

const (
	// juryPushTTL is long enough for a phone that's off until judging.
	juryPushTTL = 6 * time.Hour
	// juryMaxRows bounds one import, well past any hackathon's headcount.
	juryMaxRows = 5000
)

var juryMemberEmailHeader = regexp.MustCompile(`^member (\d+) email$`)

type JuryImportPayload struct {
	// CSV is the jury's export as uploaded.
	CSV string `json:"csv" validate:"required"`
	// DryRun reports what the import would do without changing anything.
	DryRun bool `json:"dry_run"`
}

type JuryReportResponse struct {
	Report store.JuryReport `json:"report"`
}

type JuryImportResponse struct {
	Report store.JuryReport `json:"report"`
	// ToNotify counts the people whose table is new or changed: everyone is
	// emailed, and those with an account also get a push and a feed entry.
	ToNotify int `json:"to_notify"`
	// Removed counts rows of the old list the CSV no longer has.
	Removed int `json:"removed"`
	// SendID is the send on the Emails page history; empty on a dry run or
	// when nobody needs telling.
	SendID string `json:"send_id"`
}

// parseJuryCSV reads the jury's export: a Table column, optional Project and
// Devpost columns, and any number of "Member N Email" columns, each with an
// optional "Member N Name". Rows without a table and empty member slots are
// skipped, and a person listed twice at one table counts once.
func parseJuryCSV(text string) ([]store.JuryTable, error) {
	r := csv.NewReader(strings.NewReader(strings.TrimPrefix(text, "\ufeff")))
	r.FieldsPerRecord = -1
	records, err := r.ReadAll()
	if err != nil {
		return nil, fmt.Errorf("couldn't read the CSV: %w", err)
	}
	if len(records) == 0 {
		return nil, errors.New("the CSV is empty")
	}

	col := map[string]int{}
	for i, h := range records[0] {
		col[strings.ToLower(strings.Join(strings.Fields(h), " "))] = i
	}
	column := func(name string) int {
		if i, ok := col[name]; ok {
			return i
		}
		return -1
	}
	tableCol := column("table")
	if tableCol < 0 {
		return nil, errors.New(`the CSV needs a "Table" column`)
	}
	type member struct{ email, name int }
	var members []member
	for h, i := range col {
		if m := juryMemberEmailHeader.FindStringSubmatch(h); m != nil {
			members = append(members, member{email: i, name: column("member " + m[1] + " name")})
		}
	}
	if len(members) == 0 {
		return nil, errors.New(`the CSV needs "Member 1 Email" style columns`)
	}
	projectCol, devpostCol := column("project"), column("devpost")

	field := func(rec []string, i int) string {
		if i < 0 || i >= len(rec) {
			return ""
		}
		return strings.TrimSpace(rec[i])
	}
	rows := []store.JuryTable{}
	seen := map[[2]string]bool{}
	for line, rec := range records[1:] {
		table := field(rec, tableCol)
		if table == "" {
			continue
		}
		if len(table) > 32 {
			return nil, fmt.Errorf("row %d: table %q is too long", line+2, table)
		}
		for _, m := range members {
			email := strings.ToLower(field(rec, m.email))
			if email == "" || seen[[2]string{email, table}] {
				continue
			}
			if err := Validate.Var(email, "email,max=254"); err != nil {
				return nil, fmt.Errorf("row %d: %q isn't an email address", line+2, email)
			}
			seen[[2]string{email, table}] = true
			rows = append(rows, store.JuryTable{
				Table:      table,
				Email:      email,
				Name:       field(rec, m.name),
				Project:    field(rec, projectCol),
				DevpostURL: field(rec, devpostCol),
			})
		}
	}
	if len(rows) == 0 {
		return nil, errors.New("the CSV has no one at a table")
	}
	if len(rows) > juryMaxRows {
		return nil, fmt.Errorf("the CSV has %d people at tables; the most one import takes is %d", len(rows), juryMaxRows)
	}
	return rows, nil
}

// getJuryHandler reports the imported judging tables.
//
//	@Summary		Get judging tables (Super Admin)
//	@Description	Counts the tables and people in the last jury CSV import, how many have a Harp account, and lists the rows whose email has none.
//	@Tags			superadmin/jury
//	@Produce		json
//	@Success		200	{object}	JuryReportResponse
//	@Failure		401	{object}	object{error=string}
//	@Failure		403	{object}	object{error=string}
//	@Failure		500	{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/jury [get]
func (app *application) getJuryHandler(w http.ResponseWriter, r *http.Request) {
	report, err := app.store.Jury.Report(r.Context())
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	if err := app.jsonResponse(w, http.StatusOK, JuryReportResponse{Report: *report}); err != nil {
		app.internalServerError(w, r, err)
	}
}

// importJuryHandler replaces the judging tables with the jury's CSV.
//
//	@Summary		Import judging tables (Super Admin)
//	@Description	Replaces the judging tables with the jury's CSV export (Table, Project, Devpost and Member N Name/Email columns). Everyone whose table is new or changed is emailed the judging table email, Harp account or not; those with an account also get a push and a feed entry, and see their table on their home page. With dry_run it only reports what the import would do. Refused with 409 while another email send is running.
//	@Tags			superadmin/jury
//	@Accept			json
//	@Produce		json
//	@Param			body	body		JuryImportPayload	true	"The CSV and whether to only preview"
//	@Success		200		{object}	JuryImportResponse
//	@Failure		400		{object}	object{error=string}
//	@Failure		401		{object}	object{error=string}
//	@Failure		403		{object}	object{error=string}
//	@Failure		409		{object}	object{error=string}
//	@Failure		500		{object}	object{error=string}
//	@Security		CookieAuth
//	@Router			/superadmin/jury/import [post]
func (app *application) importJuryHandler(w http.ResponseWriter, r *http.Request) {
	var payload JuryImportPayload
	if err := readJSON(w, r, &payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	if err := Validate.Struct(payload); err != nil {
		app.badRequestResponse(w, r, err)
		return
	}
	rows, err := parseJuryCSV(payload.CSV)
	if err != nil {
		app.badRequestResponse(w, r, err)
		return
	}

	var t mailer.Template
	handedOff := false
	if !payload.DryRun {
		// Held from before the import, so its emails can't be refused by
		// another send once the new tables are live.
		if !app.emailSendInFlight.CompareAndSwap(false, true) {
			app.conflictResponse(w, r, errEmailSendInFlight)
			return
		}
		defer func() {
			if !handedOff {
				app.emailSendInFlight.Store(false)
			}
		}()
		b, _ := mailer.BuiltinByKey(mailer.KeyJuryTable)
		t = b.Default
		saved, err := app.savedEmailTemplate(mailer.KeyJuryTable)
		if err != nil {
			app.internalServerError(w, r, err)
			return
		}
		if saved != nil {
			t = *saved
		}
	}

	result, err := app.store.Jury.Import(r.Context(), rows, payload.DryRun)
	if err != nil {
		app.internalServerError(w, r, err)
		return
	}
	people := map[string]bool{}
	for _, a := range result.Added {
		people[a.Email] = true
	}
	resp := JuryImportResponse{Report: result.Report, ToNotify: len(people), Removed: result.Removed}
	if !payload.DryRun && len(result.Added) > 0 {
		if resp.SendID, err = app.notifyJuryTables(r, result.Added, t); err != nil {
			app.internalServerError(w, r, err)
			return
		}
		handedOff = true
	}
	if err := app.jsonResponse(w, http.StatusOK, resp); err != nil {
		app.internalServerError(w, r, err)
	}
}

// notifyJuryTables records an email send to everyone in added and hands it,
// with their pushes, to a goroutine that releases the send slot when done.
func (app *application) notifyJuryTables(r *http.Request, added []store.JuryTable, t mailer.Template) (string, error) {
	lines := map[string][]mailer.JuryTableLine{}
	csvNames := map[string]string{}
	var emails []string
	for _, a := range added {
		if _, ok := lines[a.Email]; !ok {
			emails = append(emails, a.Email)
		}
		lines[a.Email] = append(lines[a.Email], mailer.JuryTableLine{Number: a.Table, Project: a.Project})
		if first := strings.Fields(a.Name); len(first) > 0 && csvNames[a.Email] == "" {
			csvNames[a.Email] = first[0]
		}
	}

	audience := store.EmailAudience{Mode: store.AudienceModeList, Emails: emails}
	recipients, err := app.store.EmailSends.Recipients(r.Context(), audience, mailer.KeyJuryTable)
	if err != nil {
		return "", err
	}
	for i, rec := range recipients {
		// No account means no first name on file; the jury has one.
		if rec.FirstName == nil || *rec.FirstName == "" {
			if name := csvNames[strings.ToLower(rec.Email)]; name != "" {
				recipients[i].FirstName = &name
			}
		}
	}
	audienceJSON, err := json.Marshal(audience)
	if err != nil {
		return "", err
	}
	b, _ := mailer.BuiltinByKey(mailer.KeyJuryTable)
	send := store.EmailSend{TemplateKey: mailer.KeyJuryTable, TemplateName: b.Name, Audience: audienceJSON}
	admin := getUserFromContext(r.Context())
	if err := app.store.EmailSends.Create(r.Context(), &send, admin.ID, recipients); err != nil {
		return "", err
	}
	app.requestLogger(r).Infow("dispatching judging table notifications",
		"send_id", send.ID, "queued", len(recipients), "admin_id", admin.ID)

	app.backgroundJobs.Add(1)
	go func() {
		defer app.backgroundJobs.Done()
		defer app.emailSendInFlight.Store(false)
		for _, rec := range recipients {
			if rec.UserID == nil {
				continue
			}
			mine := lines[strings.ToLower(rec.Email)]
			numbers := make([]string, len(mine))
			for i, l := range mine {
				numbers[i] = l.Number
			}
			title, body := "Your judging table", "You're at table "+numbers[0]+". Set up your project there for judging."
			if len(numbers) > 1 {
				body = "You're at tables " + strings.Join(numbers, ", ") + ". Set up each project at its table for judging."
			}
			app.notifyUser(context.Background(), *rec.UserID, title, body, "/app", juryPushTTL)
		}
		app.dispatchEmailSend(send.ID, t, recipients, func(data *mailer.TemplateData, rec store.EmailRecipient) {
			data.Tables = lines[strings.ToLower(rec.Email)]
		})
	}()
	return send.ID, nil
}
