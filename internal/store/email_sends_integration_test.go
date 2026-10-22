package store

import (
	"context"
	"errors"
	"slices"
	"testing"
)

// TestIntegrationEmailSends checks each audience filter against the shared
// seed, then a send's history. Seed: Alice accepted (released here), RSVP
// confirmed, checked in; Bob accepted but unreleased, RSVP confirmed, only a
// lunch scan; Carol a draft and a promoted walk-in, checked in; an admin with
// no application.
func TestIntegrationEmailSends(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	seedIntegration(t, db)
	seedCheckIns(t, db)
	ctx := context.Background()
	if _, err := db.ExecContext(ctx, `UPDATE applications SET released_status = 'accepted' WHERE id = 'aaaaaaaa-0000-0000-0000-000000000001'`); err != nil {
		t.Fatal(err)
	}
	s := &EmailSendsStore{db: db}
	const admin = "44444444-4444-4444-4444-444444444444"

	emails := func(a EmailAudience, key string) []string {
		t.Helper()
		recipients, err := s.Recipients(ctx, a, key)
		if err != nil {
			t.Fatal(err)
		}
		out := make([]string, len(recipients))
		for i, r := range recipients {
			out[i] = r.Email
		}
		return out
	}
	yes, no := true, false

	tests := []struct {
		name     string
		audience EmailAudience
		want     []string
	}{
		{"no filters is everyone", EmailAudience{Mode: AudienceModeFilter}, []string{"admin@example.com", "alice@example.com", "bob@example.com", "carol@example.com"}},
		{"released decision", EmailAudience{Mode: AudienceModeFilter, Statuses: []string{"accepted"}}, []string{"alice@example.com"}},
		{"unreleased decision reads as submitted", EmailAudience{Mode: AudienceModeFilter, Statuses: []string{"submitted"}}, []string{"bob@example.com"}},
		{"draft", EmailAudience{Mode: AudienceModeFilter, Statuses: []string{"draft"}}, []string{"carol@example.com"}},
		{"checked in", EmailAudience{Mode: AudienceModeFilter, CheckedIn: &yes}, []string{"alice@example.com", "carol@example.com"}},
		{"not checked in", EmailAudience{Mode: AudienceModeFilter, CheckedIn: &no}, []string{"admin@example.com", "bob@example.com"}},
		{"scan type", EmailAudience{Mode: AudienceModeFilter, ScanTypes: []string{"lunch"}}, []string{"bob@example.com"}},
		{"walk-ins", EmailAudience{Mode: AudienceModeFilter, WalkIn: &yes}, []string{"carol@example.com"}},
		{"role", EmailAudience{Mode: AudienceModeFilter, Roles: []UserRole{RoleAdmin}}, []string{"admin@example.com"}},
		{"filters combine", EmailAudience{Mode: AudienceModeFilter, RSVP: []RSVPStatus{RSVPConfirmed}, CheckedIn: &no}, []string{"bob@example.com"}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := emails(tt.audience, ""); !slices.Equal(got, tt.want) {
				t.Errorf("got %v, want %v", got, tt.want)
			}
		})
	}

	t.Run("pasted list", func(t *testing.T) {
		recipients, err := s.Recipients(ctx, EmailAudience{Mode: AudienceModeList, Emails: []string{" ALICE@example.com", "guest@example.com", "alice@example.com"}}, "")
		if err != nil {
			t.Fatal(err)
		}
		if len(recipients) != 2 {
			t.Fatalf("recipients = %+v, want alice and guest once each", recipients)
		}
		alice, guest := recipients[0], recipients[1]
		if alice.UserID == nil || alice.FirstName == nil || *alice.FirstName != "Alice" {
			t.Errorf("alice = %+v, want her account and name", alice)
		}
		if guest.Email != "guest@example.com" || guest.UserID != nil {
			t.Errorf("guest = %+v, want no account", guest)
		}
	})

	everyone := EmailAudience{Mode: AudienceModeFilter}
	all, err := s.Recipients(ctx, everyone, "t1")
	if err != nil {
		t.Fatal(err)
	}
	alice := all[slices.IndexFunc(all, func(r EmailRecipient) bool { return r.Email == "alice@example.com" })]
	bob := all[slices.IndexFunc(all, func(r EmailRecipient) bool { return r.Email == "bob@example.com" })]

	send := &EmailSend{TemplateKey: "t1", TemplateName: "Reminder", Audience: []byte(`{"mode":"filter"}`)}
	if err := s.Create(ctx, send, admin, []EmailRecipient{alice, bob}); err != nil {
		t.Fatal(err)
	}
	if err := s.MarkRecipient(ctx, send.ID, alice.Email, nil); err != nil {
		t.Fatal(err)
	}
	if err := s.MarkRecipient(ctx, send.ID, bob.Email, errors.New("bounced")); err != nil {
		t.Fatal(err)
	}

	t.Run("only a delivered send counts as already sent", func(t *testing.T) {
		recipients, err := s.Recipients(ctx, everyone, "t1")
		if err != nil {
			t.Fatal(err)
		}
		for _, r := range recipients {
			if r.AlreadySent != (r.Email == "alice@example.com") {
				t.Errorf("%s already sent = %v", r.Email, r.AlreadySent)
			}
		}
		other, err := s.Recipients(ctx, everyone, "t2")
		if err != nil {
			t.Fatal(err)
		}
		for _, r := range other {
			if r.AlreadySent {
				t.Errorf("%s already sent a different template", r.Email)
			}
		}
	})

	history, err := s.List(ctx, 10)
	if err != nil {
		t.Fatal(err)
	}
	if len(history) != 1 || history[0].Total != 2 || history[0].Sent != 1 || history[0].Failed != 1 || history[0].FinishedAt != nil {
		t.Fatalf("history = %+v, want one unfinished send, 1 sent and 1 failed of 2", history)
	}
	if history[0].SentByEmail == nil || *history[0].SentByEmail != "admin@example.com" {
		t.Errorf("sent by = %v", history[0].SentByEmail)
	}

	if err := s.Finish(ctx, send.ID); err != nil {
		t.Fatal(err)
	}
	if history, _ = s.List(ctx, 10); history[0].FinishedAt == nil {
		t.Error("send not marked finished")
	}

	failures, err := s.ListFailures(ctx, send.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(failures) != 1 || failures[0].Email != "bob@example.com" || failures[0].Error != "bounced" {
		t.Errorf("failures = %+v", failures)
	}
}
