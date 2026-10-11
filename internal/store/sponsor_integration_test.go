package store

import (
	"context"
	"errors"
	"testing"
	"time"
)

// seedSponsorIntegration layers sponsor data over seedIntegration: Alice
// (accepted) and Bob (submitted) consent, Carol consents but is a draft, and
// Dave submitted without consenting.
func seedSponsorIntegration(t *testing.T) *ApplicationsStore {
	t.Helper()
	db := integrationDB(t)
	t.Cleanup(func() { db.Close() })
	seedIntegration(t, db)
	ctx := context.Background()
	stmts := []string{
		`UPDATE applications SET responses = responses || '{"share":true,"major":"Computer Science","level":"Junior","skills":["Go","Rust"],"hackathons":"3"}'
		 WHERE id = 'aaaaaaaa-0000-0000-0000-000000000001'`,
		`UPDATE applications SET responses = responses || '{"share":true,"major":"Math","level":"Senior","skills":["Python"],"hackathons":"lots"}'
		 WHERE id = 'aaaaaaaa-0000-0000-0000-000000000002'`,
		`UPDATE applications SET responses = responses || '{"share":true,"major":"Computer Science"}'
		 WHERE id = 'aaaaaaaa-0000-0000-0000-000000000003'`,
		`INSERT INTO users (id, supertokens_user_id, email, role) VALUES
		  ('55555555-5555-5555-5555-555555555555','st-5','dave@example.com','hacker')`,
		`INSERT INTO applications (id, user_id, status, responses, submitted_at) VALUES
		  ('aaaaaaaa-0000-0000-0000-000000000005','55555555-5555-5555-5555-555555555555','submitted',
		     '{"first_name":"Dave","last_name":"Kim","share":false,"major":"Computer Science"}', NOW())`,
	}
	for _, s := range stmts {
		if _, err := db.ExecContext(ctx, s); err != nil {
			t.Fatalf("seed failed: %v\n%s", err, s)
		}
	}
	return &ApplicationsStore{db: db}
}

func sponsorIDs(items []SponsorApplicant) map[string]bool {
	ids := map[string]bool{}
	for _, a := range items {
		ids[deref(a.FirstName)] = true
	}
	return ids
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

func TestIntegrationListForSponsor(t *testing.T) {
	s := seedSponsorIntegration(t)
	ctx := context.Background()
	min2 := 2.0
	yes, no := true, false
	bob := "bob"

	cases := []struct {
		name string
		q    SponsorApplicantQuery
		want []string
	}{
		{name: "consented, non-draft only", q: SponsorApplicantQuery{ConsentField: "share"}, want: []string{"Alice", "Bob"}},
		{name: "no consent field shows nobody", q: SponsorApplicantQuery{}, want: nil},
		{name: "contains", q: SponsorApplicantQuery{ConsentField: "share", Filters: []SponsorFieldFilter{
			{Field: "major", Op: SponsorOpContains, Values: []string{"comp"}}}}, want: []string{"Alice"}},
		{name: "in", q: SponsorApplicantQuery{ConsentField: "share", Filters: []SponsorFieldFilter{
			{Field: "level", Op: SponsorOpIn, Values: []string{"Senior", "Sophomore"}}}}, want: []string{"Bob"}},
		{name: "any", q: SponsorApplicantQuery{ConsentField: "share", Filters: []SponsorFieldFilter{
			{Field: "skills", Op: SponsorOpAny, Values: []string{"Rust", "C"}}}}, want: []string{"Alice"}},
		{name: "range skips non-numbers", q: SponsorApplicantQuery{ConsentField: "share", Filters: []SponsorFieldFilter{
			{Field: "hackathons", Op: SponsorOpRange, Min: &min2}}}, want: []string{"Alice"}},
		{name: "checked false", q: SponsorApplicantQuery{ConsentField: "share", Filters: []SponsorFieldFilter{
			{Field: "share", Op: SponsorOpChecked, Values: []string{"false"}}}}, want: nil},
		{name: "search", q: SponsorApplicantQuery{ConsentField: "share", Search: &bob}, want: []string{"Bob"}},
		{name: "checked in", q: SponsorApplicantQuery{ConsentField: "share", CheckedIn: &yes}, want: nil},
		{name: "not checked in", q: SponsorApplicantQuery{ConsentField: "share", CheckedIn: &no}, want: []string{"Alice", "Bob"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			result, err := s.ListForSponsor(ctx, tc.q, nil, DirectionForward, 50)
			if err != nil {
				t.Fatal(err)
			}
			got := sponsorIDs(result.Applicants)
			if len(got) != len(tc.want) {
				t.Fatalf("got %v, want %v", got, tc.want)
			}
			for _, name := range tc.want {
				if !got[name] {
					t.Fatalf("got %v, want %v", got, tc.want)
				}
			}
		})
	}

	t.Run("pages with cursors", func(t *testing.T) {
		q := SponsorApplicantQuery{ConsentField: "share"}
		first, err := s.ListForSponsor(ctx, q, nil, DirectionForward, 1)
		if err != nil {
			t.Fatal(err)
		}
		if len(first.Applicants) != 1 || !first.HasMore || first.NextCursor == nil {
			t.Fatalf("first page: %+v", first)
		}
		cursor, err := DecodeCursor(*first.NextCursor)
		if err != nil {
			t.Fatal(err)
		}
		second, err := s.ListForSponsor(ctx, q, cursor, DirectionForward, 1)
		if err != nil {
			t.Fatal(err)
		}
		if len(second.Applicants) != 1 || second.Applicants[0].ID == first.Applicants[0].ID || second.PrevCursor == nil {
			t.Fatalf("second page: %+v", second)
		}
	})

	t.Run("export is sorted by last name", func(t *testing.T) {
		all, err := s.ListAllForSponsor(ctx, SponsorApplicantQuery{ConsentField: "share"}, 10)
		if err != nil {
			t.Fatal(err)
		}
		if len(all) != 2 || deref(all[0].LastName) != "Lee" || deref(all[1].LastName) != "Ng" {
			t.Fatalf("got %+v", all)
		}
	})

	t.Run("get refuses drafts and non-consenting applicants", func(t *testing.T) {
		if _, err := s.GetForSponsor(ctx, "aaaaaaaa-0000-0000-0000-000000000003", "share"); !errors.Is(err, ErrNotFound) {
			t.Fatalf("draft: got %v, want ErrNotFound", err)
		}
		if _, err := s.GetForSponsor(ctx, "aaaaaaaa-0000-0000-0000-000000000005", "share"); !errors.Is(err, ErrNotFound) {
			t.Fatalf("no consent: got %v, want ErrNotFound", err)
		}
		alice, err := s.GetForSponsor(ctx, "aaaaaaaa-0000-0000-0000-000000000001", "share")
		if err != nil {
			t.Fatal(err)
		}
		if alice.Email != "alice@example.com" || alice.HasResume || alice.Responses["major"] != "Computer Science" {
			t.Fatalf("got %+v", alice)
		}
	})
}

func TestIntegrationSponsorAccessFindActive(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	ctx := context.Background()
	if _, err := db.ExecContext(ctx, `TRUNCATE sponsors CASCADE`); err != nil {
		t.Fatal(err)
	}

	sponsors := &SponsorsStore{db: db}
	acme := &Sponsor{Name: "Acme"}
	vip := &Sponsor{Name: "VIP Corp"}
	for _, sp := range []*Sponsor{acme, vip} {
		if err := sponsors.Create(ctx, sp); err != nil {
			t.Fatal(err)
		}
	}

	access := &SponsorAccessStore{db: db}
	str := func(s string) *string { return &s }
	future, past := time.Now().Add(time.Hour), time.Now().Add(-time.Hour)
	for _, a := range []*SponsorAccess{
		{SponsorID: acme.ID, Domain: str("acme.com"), ExpiresAt: future},
		{SponsorID: vip.ID, Email: str("vip@acme.com"), ExpiresAt: future},
		{SponsorID: acme.ID, Domain: str("old.com"), ExpiresAt: past},
	} {
		if err := access.Create(ctx, a); err != nil {
			t.Fatal(err)
		}
		if a.ID == "" || a.SponsorName == "" {
			t.Fatalf("create did not return the row: %+v", a)
		}
	}
	if err := access.Create(ctx, &SponsorAccess{SponsorID: vip.ID, Domain: str("ACME.com"), ExpiresAt: future}); !errors.Is(err, ErrConflict) {
		t.Fatalf("duplicate domain: got %v, want ErrConflict", err)
	}
	if err := access.Create(ctx, &SponsorAccess{SponsorID: "00000000-0000-0000-0000-000000000000", Email: str("x@y.com"), ExpiresAt: future}); !errors.Is(err, ErrNotFound) {
		t.Fatalf("unknown sponsor: got %v, want ErrNotFound", err)
	}

	cases := map[string]string{
		"recruiter@acme.com":  "Acme",
		"RECRUITER@ACME.COM":  "Acme",
		"vip@acme.com":        "VIP Corp", // exact email beats the domain
		"recruiter@old.com":   "",         // expired
		"x@evilacme.com":      "",         // lookalike domain
		"acme.com@gmail.com":  "",
		"someone@example.com": "",
	}
	for email, want := range cases {
		got, err := access.FindActive(ctx, email)
		if want == "" {
			if !errors.Is(err, ErrNotFound) {
				t.Errorf("%s: got %v, want ErrNotFound", email, err)
			}
			continue
		}
		if err != nil {
			t.Errorf("%s: %v", email, err)
			continue
		}
		if got.SponsorName != want {
			t.Errorf("%s: got sponsor %q, want %q", email, got.SponsorName, want)
		}
	}
}
