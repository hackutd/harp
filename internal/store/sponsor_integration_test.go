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
	visible := []string{"major", "level", "skills"}

	cases := []struct {
		name string
		q    SponsorApplicantQuery
		want []string
	}{
		{name: "consented, non-draft only", q: SponsorApplicantQuery{ConsentField: "share"}, want: []string{"Alice", "Bob"}},
		{name: "status accepted", q: SponsorApplicantQuery{ConsentField: "share", Status: StatusAccepted}, want: []string{"Alice"}},
		{name: "status submitted", q: SponsorApplicantQuery{ConsentField: "share", Status: StatusSubmitted}, want: []string{"Bob"}},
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
		{name: "search", q: SponsorApplicantQuery{ConsentField: "share", Search: []string{"bob"}}, want: []string{"Bob"}},
		{name: "search answers, every word", q: SponsorApplicantQuery{ConsentField: "share",
			Search: []string{"computer", "JUNIOR"}, SearchFields: visible}, want: []string{"Alice"}},
		{name: "search multi-select", q: SponsorApplicantQuery{ConsentField: "share",
			Search: []string{"python"}, SearchFields: visible}, want: []string{"Bob"}},
		{name: "search skips fields not listed", q: SponsorApplicantQuery{ConsentField: "share",
			Search: []string{"lots"}, SearchFields: visible}, want: nil},
		{name: "search wildcards are literal", q: SponsorApplicantQuery{ConsentField: "share",
			Search: []string{"%"}, SearchFields: visible}, want: nil},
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
		// The counts span every match, not the one-row page.
		if first.TotalCount != 2 || first.ResumeCount != 0 {
			t.Fatalf("counts: total %d, resumes %d", first.TotalCount, first.ResumeCount)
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
		if _, err := s.GetForSponsor(ctx, "aaaaaaaa-0000-0000-0000-000000000003", "share", ""); !errors.Is(err, ErrNotFound) {
			t.Fatalf("draft: got %v, want ErrNotFound", err)
		}
		if _, err := s.GetForSponsor(ctx, "aaaaaaaa-0000-0000-0000-000000000005", "share", ""); !errors.Is(err, ErrNotFound) {
			t.Fatalf("no consent: got %v, want ErrNotFound", err)
		}
		alice, err := s.GetForSponsor(ctx, "aaaaaaaa-0000-0000-0000-000000000001", "share", "")
		if err != nil {
			t.Fatal(err)
		}
		if alice.Email != "alice@example.com" || alice.HasResume || alice.Responses["major"] != "Computer Science" {
			t.Fatalf("got %+v", alice)
		}
	})

	t.Run("priority narrows to submissions by the deadline", func(t *testing.T) {
		// Alice came in a day before Bob; the deadline sits between them.
		stmts := []string{
			`UPDATE applications SET submitted_at = '2026-09-01 20:00Z' WHERE id = 'aaaaaaaa-0000-0000-0000-000000000001'`,
			`UPDATE applications SET submitted_at = '2026-09-02 15:00Z' WHERE id = 'aaaaaaaa-0000-0000-0000-000000000002'`,
		}
		for _, stmt := range stmts {
			if _, err := s.db.ExecContext(ctx, stmt); err != nil {
				t.Fatal(err)
			}
		}
		deadline := time.Date(2026, 9, 2, 0, 0, 0, 0, time.UTC)
		result, err := s.ListForSponsor(ctx, SponsorApplicantQuery{ConsentField: "share", PriorityOnly: true, PriorityDeadline: &deadline}, nil, DirectionForward, 50)
		if err != nil {
			t.Fatal(err)
		}
		if got := sponsorIDs(result.Applicants); len(got) != 1 || !got["Alice"] || result.TotalCount != 1 {
			t.Fatalf("got %v (total %d), want Alice", got, result.TotalCount)
		}
		if result.Applicants[0].SubmittedAt == nil || !result.Applicants[0].SubmittedAt.Equal(time.Date(2026, 9, 1, 20, 0, 0, 0, time.UTC)) {
			t.Fatalf("submitted_at: %v", result.Applicants[0].SubmittedAt)
		}
		// Without a deadline nobody is priority.
		none, err := s.ListForSponsor(ctx, SponsorApplicantQuery{ConsentField: "share", PriorityOnly: true}, nil, DirectionForward, 50)
		if err != nil {
			t.Fatal(err)
		}
		if len(none.Applicants) != 0 || none.TotalCount != 0 {
			t.Fatalf("got %+v, want nobody", none)
		}
	})

	t.Run("resumes come in stable parts, oldest application first", func(t *testing.T) {
		stmts := []string{
			`UPDATE applications SET resume_path = 'r/alice.pdf', created_at = '2026-08-02 00:00Z' WHERE id = 'aaaaaaaa-0000-0000-0000-000000000001'`,
			`UPDATE applications SET resume_path = 'r/bob.pdf', created_at = '2026-08-01 00:00Z' WHERE id = 'aaaaaaaa-0000-0000-0000-000000000002'`,
			`UPDATE applications SET resume_path = 'r/carol.pdf' WHERE id = 'aaaaaaaa-0000-0000-0000-000000000003'`,
		}
		for _, stmt := range stmts {
			if _, err := s.db.ExecContext(ctx, stmt); err != nil {
				t.Fatal(err)
			}
		}
		q := SponsorApplicantQuery{ConsentField: "share"}
		first, err := s.ListResumesForSponsor(ctx, q, 0, 1)
		if err != nil {
			t.Fatal(err)
		}
		if len(first) != 1 || deref(first[0].FirstName) != "Bob" {
			t.Fatalf("first part: %+v", first)
		}
		second, err := s.ListResumesForSponsor(ctx, q, 1, 1)
		if err != nil {
			t.Fatal(err)
		}
		if len(second) != 1 || deref(second[0].FirstName) != "Alice" {
			t.Fatalf("second part: %+v", second)
		}
		// Carol is a draft, so she is never a third part.
		third, err := s.ListResumesForSponsor(ctx, q, 2, 1)
		if err != nil {
			t.Fatal(err)
		}
		if len(third) != 0 {
			t.Fatalf("third part: %+v", third)
		}
	})
}

func TestIntegrationSponsorTeam(t *testing.T) {
	s := seedSponsorIntegration(t)
	ctx := context.Background()
	if _, err := s.db.ExecContext(ctx, `TRUNCATE sponsors CASCADE`); err != nil {
		t.Fatal(err)
	}
	sponsors := &SponsorsStore{db: s.db}
	acme, other := &Sponsor{Name: "Acme"}, &Sponsor{Name: "Other"}
	for _, sp := range []*Sponsor{acme, other} {
		if err := sponsors.Create(ctx, sp); err != nil {
			t.Fatal(err)
		}
	}
	team := &SponsorTeamStore{db: s.db}
	const (
		alice     = "aaaaaaaa-0000-0000-0000-000000000001"
		bob       = "aaaaaaaa-0000-0000-0000-000000000002"
		recruiter = "11111111-1111-1111-1111-111111111111"
		teammate  = "22222222-2222-2222-2222-222222222222"
	)

	t.Run("stars are per sponsor and filter the list", func(t *testing.T) {
		if err := team.SetStar(ctx, acme.ID, alice, recruiter, true); err != nil {
			t.Fatal(err)
		}
		// Starring twice is a no-op, not a conflict.
		if err := team.SetStar(ctx, acme.ID, alice, teammate, true); err != nil {
			t.Fatal(err)
		}
		starred, err := s.ListForSponsor(ctx, SponsorApplicantQuery{ConsentField: "share", SponsorID: acme.ID, StarredOnly: true}, nil, DirectionForward, 50)
		if err != nil {
			t.Fatal(err)
		}
		if len(starred.Applicants) != 1 || !starred.Applicants[0].Starred || starred.Applicants[0].ID != alice {
			t.Fatalf("acme starred: %+v", starred.Applicants)
		}
		theirs, err := s.ListForSponsor(ctx, SponsorApplicantQuery{ConsentField: "share", SponsorID: other.ID, StarredOnly: true}, nil, DirectionForward, 50)
		if err != nil {
			t.Fatal(err)
		}
		if len(theirs.Applicants) != 0 {
			t.Fatalf("another sponsor sees acme's stars: %+v", theirs.Applicants)
		}
		got, err := s.GetForSponsor(ctx, alice, "share", acme.ID)
		if err != nil || !got.Starred {
			t.Fatalf("get: %+v, %v", got, err)
		}
		if err := team.SetStar(ctx, acme.ID, alice, recruiter, false); err != nil {
			t.Fatal(err)
		}
		if got, _ := s.GetForSponsor(ctx, alice, "share", acme.ID); got.Starred {
			t.Fatal("still starred after unstarring")
		}
	})

	t.Run("viewed marks are per sponsor and filter the list", func(t *testing.T) {
		if err := team.SetViewed(ctx, acme.ID, alice, recruiter, true); err != nil {
			t.Fatal(err)
		}
		// Marking twice is a no-op, not a conflict.
		if err := team.SetViewed(ctx, acme.ID, alice, teammate, true); err != nil {
			t.Fatal(err)
		}
		yes, no := true, false
		viewed, err := s.ListForSponsor(ctx, SponsorApplicantQuery{ConsentField: "share", SponsorID: acme.ID, Viewed: &yes}, nil, DirectionForward, 50)
		if err != nil {
			t.Fatal(err)
		}
		if len(viewed.Applicants) != 1 || !viewed.Applicants[0].Viewed || viewed.Applicants[0].ID != alice {
			t.Fatalf("acme viewed: %+v", viewed.Applicants)
		}
		unviewed, err := s.ListForSponsor(ctx, SponsorApplicantQuery{ConsentField: "share", SponsorID: acme.ID, Viewed: &no}, nil, DirectionForward, 50)
		if err != nil {
			t.Fatal(err)
		}
		if len(unviewed.Applicants) != 1 || unviewed.Applicants[0].Viewed || unviewed.Applicants[0].ID != bob {
			t.Fatalf("acme not viewed: %+v", unviewed.Applicants)
		}
		theirs, err := s.ListForSponsor(ctx, SponsorApplicantQuery{ConsentField: "share", SponsorID: other.ID, Viewed: &yes}, nil, DirectionForward, 50)
		if err != nil {
			t.Fatal(err)
		}
		if len(theirs.Applicants) != 0 {
			t.Fatalf("another sponsor sees acme's viewed marks: %+v", theirs.Applicants)
		}
		if err := team.SetViewed(ctx, acme.ID, alice, recruiter, false); err != nil {
			t.Fatal(err)
		}
		if got, _ := s.GetForSponsor(ctx, alice, "share", acme.ID); got.Viewed {
			t.Fatal("still viewed after unmarking")
		}
	})

	t.Run("stats count the consented pool and the sponsor's own marks", func(t *testing.T) {
		if err := team.SetStar(ctx, acme.ID, alice, recruiter, true); err != nil {
			t.Fatal(err)
		}
		if err := team.SetViewed(ctx, acme.ID, bob, recruiter, true); err != nil {
			t.Fatal(err)
		}
		if err := team.SetViewed(ctx, other.ID, alice, teammate, true); err != nil {
			t.Fatal(err)
		}
		stats, err := s.StatsForSponsor(ctx, "share", acme.ID)
		if err != nil {
			t.Fatal(err)
		}
		// Alice and Bob consent; Carol is a draft and Dave did not consent.
		if stats.Total != 2 || stats.Starred != 1 || stats.Viewed != 1 || stats.WithResume != 0 {
			t.Fatalf("acme stats: %+v", stats)
		}
		preview, err := s.StatsForSponsor(ctx, "share", "")
		if err != nil {
			t.Fatal(err)
		}
		if preview.Total != 2 || preview.Starred != 0 || preview.Viewed != 0 {
			t.Fatalf("preview stats: %+v", preview)
		}
		none, err := s.StatsForSponsor(ctx, "", acme.ID)
		if err != nil {
			t.Fatal(err)
		}
		if none.Total != 0 {
			t.Fatalf("no consent field should count nobody: %+v", none)
		}
	})

	t.Run("a bulk selection narrows the export", func(t *testing.T) {
		all, err := s.ListAllForSponsor(ctx, SponsorApplicantQuery{ConsentField: "share", IDs: []string{bob}}, 10)
		if err != nil {
			t.Fatal(err)
		}
		if len(all) != 1 || all[0].ID != bob {
			t.Fatalf("got %+v", all)
		}
	})

	t.Run("notes are one per author, shared with the team, blank deletes", func(t *testing.T) {
		for _, n := range []struct{ author, text string }{
			{recruiter, "first draft"}, {recruiter, "Strong Go"}, {teammate, "Met at booth"},
		} {
			if err := team.SaveNote(ctx, acme.ID, alice, n.author, n.text); err != nil {
				t.Fatal(err)
			}
		}
		notes, err := team.ListNotes(ctx, acme.ID, alice)
		if err != nil {
			t.Fatal(err)
		}
		if len(notes) != 2 {
			t.Fatalf("want one note per author, got %+v", notes)
		}
		for _, n := range notes {
			if n.AuthorID == recruiter && n.Notes != "Strong Go" {
				t.Fatalf("edit did not replace the note: %+v", n)
			}
		}
		if theirs, _ := team.ListNotes(ctx, other.ID, alice); len(theirs) != 0 {
			t.Fatalf("another sponsor sees acme's notes: %+v", theirs)
		}
		if err := team.SaveNote(ctx, acme.ID, alice, recruiter, "  "); err != nil {
			t.Fatal(err)
		}
		if notes, _ := team.ListNotes(ctx, acme.ID, alice); len(notes) != 1 {
			t.Fatalf("blank note should delete, got %+v", notes)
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

func TestIntegrationUsersListByEmailOrDomain(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	ctx := context.Background()
	if _, err := db.ExecContext(ctx, `TRUNCATE users CASCADE`); err != nil {
		t.Fatal(err)
	}
	for i, row := range [][2]string{
		{"Recruiter@Acme.com", "hacker"}, {"ops@acme.com", "admin"}, {"vip@acme.com", "sponsor"},
		{"x@evilacme.com", "hacker"}, {"acme.com@gmail.com", "hacker"}, {"someone@example.com", "hacker"},
	} {
		if _, err := db.ExecContext(ctx, `INSERT INTO users (supertokens_user_id, email, role) VALUES ($1, $2, $3)`,
			"st-"+string(rune('a'+i)), row[0], row[1]); err != nil {
			t.Fatal(err)
		}
	}
	users := &UsersStore{db: db}

	emails := func(r *UserSearchResult) []string {
		out := make([]string, len(r.Users))
		for i, u := range r.Users {
			out[i] = u.Email
		}
		return out
	}

	byDomain, err := users.ListByEmailOrDomain(ctx, "", "ACME.com", 20)
	if err != nil {
		t.Fatal(err)
	}
	if got := emails(byDomain); len(got) != 3 || got[0] != "ops@acme.com" || got[1] != "Recruiter@Acme.com" || got[2] != "vip@acme.com" {
		t.Fatalf("domain match, want the three acme.com accounts by email, got %v", got)
	}
	if byDomain.TotalCount != 3 {
		t.Fatalf("domain total: got %d, want 3", byDomain.TotalCount)
	}
	if byDomain.Users[0].Role != RoleAdmin || byDomain.Users[2].Role != RoleSponsor {
		t.Fatalf("roles not carried through: %+v", byDomain.Users)
	}

	capped, err := users.ListByEmailOrDomain(ctx, "", "acme.com", 1)
	if err != nil {
		t.Fatal(err)
	}
	if len(capped.Users) != 1 || capped.TotalCount != 3 {
		t.Fatalf("limit 1: want 1 row of 3, got %d of %d", len(capped.Users), capped.TotalCount)
	}

	byEmail, err := users.ListByEmailOrDomain(ctx, "recruiter@acme.com", "", 20)
	if err != nil {
		t.Fatal(err)
	}
	if got := emails(byEmail); len(got) != 1 || got[0] != "Recruiter@Acme.com" || byEmail.TotalCount != 1 {
		t.Fatalf("email match should be case-insensitive and exact, got %v", got)
	}

	none, err := users.ListByEmailOrDomain(ctx, "nobody@acme.com", "", 20)
	if err != nil {
		t.Fatal(err)
	}
	if len(none.Users) != 0 || none.TotalCount != 0 {
		t.Fatalf("no match: got %+v", none)
	}
}

func TestIntegrationSponsorBoothShares(t *testing.T) {
	s := seedSponsorIntegration(t)
	ctx := context.Background()
	if _, err := s.db.ExecContext(ctx, `TRUNCATE sponsors CASCADE`); err != nil {
		t.Fatal(err)
	}
	sponsors := &SponsorsStore{db: s.db}
	acme, other := &Sponsor{Name: "Acme"}, &Sponsor{Name: "Other"}
	for _, sp := range []*Sponsor{acme, other} {
		if err := sponsors.Create(ctx, sp); err != nil {
			t.Fatal(err)
		}
	}
	const (
		daveUser = "55555555-5555-5555-5555-555555555555"
		daveApp  = "aaaaaaaa-0000-0000-0000-000000000005"
	)

	// No share before checking in, so a photo of the QR can't share from home.
	if err := sponsors.ShareBooth(ctx, acme.ID, daveUser); !errors.Is(err, ErrNotCheckedIn) {
		t.Fatalf("before check-in: got %v, want ErrNotCheckedIn", err)
	}
	if shared, err := sponsors.HasSharedBooth(ctx, acme.ID, daveUser); err != nil || shared {
		t.Fatalf("shared before check-in: %v, %v", shared, err)
	}
	if _, err := s.db.ExecContext(ctx,
		`INSERT INTO scans (user_id, scan_type) VALUES ($1, 'check_in')`, daveUser); err != nil {
		t.Fatal(err)
	}

	// Dave never ticked the consent box; sharing at Acme's booth shows him to Acme alone.
	if err := sponsors.ShareBooth(ctx, acme.ID, daveUser); err != nil {
		t.Fatal(err)
	}
	if err := sponsors.ShareBooth(ctx, acme.ID, daveUser); err != nil {
		t.Fatalf("sharing twice: %v", err)
	}
	if shared, err := sponsors.HasSharedBooth(ctx, acme.ID, daveUser); err != nil || !shared {
		t.Fatalf("has shared: %v, %v", shared, err)
	}
	if _, err := s.GetForSponsor(ctx, daveApp, "share", acme.ID); err != nil {
		t.Fatalf("acme get: %v", err)
	}
	if _, err := s.GetForSponsor(ctx, daveApp, "share", other.ID); !errors.Is(err, ErrNotFound) {
		t.Fatalf("other sponsor: got %v, want ErrNotFound", err)
	}

	booth, err := s.ListForSponsor(ctx, SponsorApplicantQuery{ConsentField: "share", SponsorID: acme.ID, BoothOnly: true}, nil, DirectionForward, 50)
	if err != nil {
		t.Fatal(err)
	}
	if ids := sponsorIDs(booth.Applicants); len(ids) != 1 || !ids["Dave"] {
		t.Fatalf("booth only: %+v", ids)
	}
	all, err := s.ListForSponsor(ctx, SponsorApplicantQuery{ConsentField: "share", SponsorID: acme.ID}, nil, DirectionForward, 50)
	if err != nil {
		t.Fatal(err)
	}
	if ids := sponsorIDs(all.Applicants); len(ids) != 3 || !ids["Alice"] || !ids["Bob"] || !ids["Dave"] {
		t.Fatalf("consented plus booth: %+v", ids)
	}
	// With no consent field configured, a booth share still counts.
	none, err := s.ListForSponsor(ctx, SponsorApplicantQuery{SponsorID: acme.ID}, nil, DirectionForward, 50)
	if err != nil {
		t.Fatal(err)
	}
	if ids := sponsorIDs(none.Applicants); len(ids) != 1 || !ids["Dave"] {
		t.Fatalf("no consent field: %+v", ids)
	}

	if err := sponsors.UnshareBooth(ctx, acme.ID, daveUser); err != nil {
		t.Fatal(err)
	}
	if _, err := s.GetForSponsor(ctx, daveApp, "share", acme.ID); !errors.Is(err, ErrNotFound) {
		t.Fatalf("after unsharing: got %v, want ErrNotFound", err)
	}
	if err := sponsors.ShareBooth(ctx, "00000000-0000-0000-0000-000000000000", daveUser); !errors.Is(err, ErrNotFound) {
		t.Fatalf("unknown sponsor: got %v, want ErrNotFound", err)
	}
}

func TestIntegrationSponsorRenameTier(t *testing.T) {
	db := integrationDB(t)
	ctx := context.Background()
	if _, err := db.ExecContext(ctx, `TRUNCATE sponsors CASCADE`); err != nil {
		t.Fatal(err)
	}
	sponsors := &SponsorsStore{db: db}
	for _, sp := range []*Sponsor{
		{Name: "A", Tier: "Other Sponsors"},
		{Name: "B", Tier: "Other Sponsors"},
		{Name: "C", Tier: "Gold"},
	} {
		if err := sponsors.Create(ctx, sp); err != nil {
			t.Fatal(err)
		}
	}

	if err := sponsors.RenameTier(ctx, "Other Sponsors", "gold"); !errors.Is(err, ErrConflict) {
		t.Fatalf("renaming onto Gold: got %v, want ErrConflict", err)
	}
	if err := sponsors.RenameTier(ctx, "Other Sponsors", "Partners"); err != nil {
		t.Fatal(err)
	}
	if err := sponsors.RenameTier(ctx, "Gold", "GOLD"); err != nil {
		t.Fatalf("case-only rename: %v", err)
	}

	got := map[string]string{}
	list, err := sponsors.List(ctx)
	if err != nil {
		t.Fatal(err)
	}
	for _, sp := range list {
		got[sp.Name] = sp.Tier
	}
	want := map[string]string{"A": "Partners", "B": "Partners", "C": "GOLD"}
	for name, tier := range want {
		if got[name] != tier {
			t.Errorf("%s: tier %q, want %q", name, got[name], tier)
		}
	}
}

func TestIntegrationSponsorChallenge(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	ctx := context.Background()
	if _, err := db.ExecContext(ctx, `TRUNCATE sponsors CASCADE`); err != nil {
		t.Fatal(err)
	}
	sponsors := &SponsorsStore{db: db}

	sp := &Sponsor{Name: "HackUTD", Tier: "HackUTD", Hidden: true,
		ChallengeTitle: "Best Overall", ChallengeStatement: "Build anything.",
		ChallengeResourcesURL: "https://hackutd.co",
		ChallengePrizes:       TrackPrizes{{Place: "1st", Prize: "$1000"}}}
	if err := sponsors.Create(ctx, sp); err != nil {
		t.Fatal(err)
	}

	got, err := sponsors.GetByID(ctx, sp.ID)
	if err != nil {
		t.Fatal(err)
	}
	if !got.Hidden || got.ChallengeTitle != "Best Overall" || got.ChallengeStatement != "Build anything." ||
		got.ChallengeResourcesURL != "https://hackutd.co" || len(got.ChallengePrizes) != 1 || got.ChallengePrizes[0].Prize != "$1000" {
		t.Fatalf("after create: got %+v", got)
	}

	// Removing the challenge and unhiding clears every field.
	sp.Hidden, sp.ChallengeTitle, sp.ChallengeStatement, sp.ChallengeResourcesURL, sp.ChallengePrizes = false, "", "", "", nil
	if err := sponsors.Update(ctx, sp); err != nil {
		t.Fatal(err)
	}
	list, err := sponsors.List(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(list) != 1 || list[0].Hidden || list[0].ChallengeTitle != "" || list[0].ChallengePrizes == nil || len(list[0].ChallengePrizes) != 0 {
		t.Fatalf("after clearing: got %+v", list)
	}
}

func TestIntegrationSponsorTeamListMembers(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	ctx := context.Background()
	if _, err := db.ExecContext(ctx, `TRUNCATE sponsors, users CASCADE`); err != nil {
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
		{SponsorID: acme.ID, Email: str("guest@gmail.com"), ExpiresAt: future},
		{SponsorID: acme.ID, Email: str("gone@old.com"), ExpiresAt: past},
		{SponsorID: vip.ID, Email: str("vip@acme.com"), ExpiresAt: future},
	} {
		if err := access.Create(ctx, a); err != nil {
			t.Fatal(err)
		}
	}

	stmts := []string{
		`INSERT INTO users (id, supertokens_user_id, email, role) VALUES
		  ('11111111-0000-0000-0000-000000000001','st-a','ada@acme.com','sponsor'),
		  ('11111111-0000-0000-0000-000000000002','st-b','bob@ACME.com','sponsor'),
		  ('11111111-0000-0000-0000-000000000003','st-g','guest@gmail.com','sponsor'),
		  ('11111111-0000-0000-0000-000000000004','st-v','vip@acme.com','sponsor'),
		  ('11111111-0000-0000-0000-000000000005','st-o','gone@old.com','sponsor'),
		  ('11111111-0000-0000-0000-000000000006','st-h','hacker@acme.com','hacker')`,
		`INSERT INTO directory_profiles (user_id, display_name) VALUES
		  ('11111111-0000-0000-0000-000000000001','Ada'),
		  ('11111111-0000-0000-0000-000000000002','Bob')`,
		`INSERT INTO directory_memberships (hackathon_id, user_id, sponsor_id, hidden_by_self) VALUES
		  (current_hackathon_id(),'11111111-0000-0000-0000-000000000001','` + acme.ID + `',false),
		  (current_hackathon_id(),'11111111-0000-0000-0000-000000000002','` + acme.ID + `',true)`,
	}
	for _, s := range stmts {
		if _, err := db.ExecContext(ctx, s); err != nil {
			t.Fatalf("seed failed: %v\n%s", err, s)
		}
	}

	members, err := (&SponsorTeamStore{db: db}).ListMembers(ctx, acme.ID)
	if err != nil {
		t.Fatal(err)
	}
	got := map[string]string{}
	for _, m := range members {
		got[m.Email] = deref(m.DisplayName)
	}
	// vip@acme.com is VIP Corp's (exact email wins), gone@ expired, hacker@ isn't a sponsor.
	want := map[string]string{"ada@acme.com": "Ada", "bob@ACME.com": "", "guest@gmail.com": ""}
	if len(got) != len(want) {
		t.Fatalf("got %v, want %v", got, want)
	}
	for email, name := range want {
		if n, ok := got[email]; !ok || n != name {
			t.Errorf("%s: got %q (present %v), want %q", email, n, ok, name)
		}
	}
}
