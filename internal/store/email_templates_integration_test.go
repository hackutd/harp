package store

import (
	"context"
	"errors"
	"testing"
)

// TestIntegrationEmailTemplates saves a built-in override twice and a custom
// campaign once, checking each save lands as a version and that an update
// never creates a template.
func TestIntegrationEmailTemplates(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	seedIntegration(t, db)
	ctx := context.Background()
	if _, err := db.ExecContext(ctx, `TRUNCATE email_templates CASCADE`); err != nil {
		t.Fatal(err)
	}
	s := &EmailTemplatesStore{db: db}
	const admin = "44444444-4444-4444-4444-444444444444"

	accepted := &EmailTemplate{Key: "decision_accepted", Name: "Accepted", Subject: "v1", HTML: "<p>v1</p>"}
	if err := s.Save(ctx, accepted, true, admin); err != nil {
		t.Fatal(err)
	}
	accepted.Subject, accepted.ReplyTo = "v2", "hello@example.com"
	accepted.Attachments = EmailAttachments{{ID: "0123456789abcdef0123456789abcdef", Filename: "Travel.pdf"}}
	if err := s.Save(ctx, accepted, true, admin); err != nil {
		t.Fatal(err)
	}

	got, err := s.Get(ctx, "decision_accepted")
	if err != nil {
		t.Fatal(err)
	}
	if got.Subject != "v2" || got.ReplyTo != "hello@example.com" || len(got.Attachments) != 1 || got.Attachments[0].Filename != "Travel.pdf" {
		t.Errorf("saved = %+v", got)
	}

	versions, err := s.ListVersions(ctx, "decision_accepted", 10)
	if err != nil {
		t.Fatal(err)
	}
	if len(versions) != 2 || versions[0].Subject != "v2" || versions[1].Subject != "v1" {
		t.Fatalf("versions = %+v, want v2 then v1", versions)
	}
	if len(versions[0].Attachments) != 1 || versions[1].Attachments == nil || len(versions[1].Attachments) != 0 {
		t.Errorf("version attachments = %+v then %+v, want one then none", versions[0].Attachments, versions[1].Attachments)
	}
	if versions[0].CreatedByEmail == nil || *versions[0].CreatedByEmail != "admin@example.com" {
		t.Errorf("version author = %v", versions[0].CreatedByEmail)
	}

	campaign := &EmailTemplate{Name: "RSVP reminder", Subject: "s", HTML: "h"}
	if err := s.Save(ctx, campaign, false, admin); err != nil {
		t.Fatal(err)
	}
	if campaign.Key == "" {
		t.Fatal("campaign got no key")
	}

	if err := s.Save(ctx, &EmailTemplate{Key: "missing", Name: "n", Subject: "s", HTML: "h"}, false, admin); !errors.Is(err, ErrNotFound) {
		t.Errorf("update of a missing template: err = %v, want ErrNotFound", err)
	}

	list, err := s.List(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(list) != 2 {
		t.Errorf("listed %d templates, want 2", len(list))
	}

	if err := s.Delete(ctx, campaign.Key); err != nil {
		t.Fatal(err)
	}
	if v, err := s.ListVersions(ctx, campaign.Key, 10); err != nil || len(v) != 0 {
		t.Errorf("deleted campaign kept versions: %v, %v", v, err)
	}
	if err := s.Delete(ctx, campaign.Key); !errors.Is(err, ErrNotFound) {
		t.Errorf("second delete: err = %v, want ErrNotFound", err)
	}
}
