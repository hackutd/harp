package store

import (
	"context"
	"database/sql"
	"errors"
	"testing"
	"time"
)

// otherHackathon adds a non-current hackathon for the test and removes it, with
// everything that hangs off it, afterwards.
func otherHackathon(t *testing.T, db *sql.DB) string {
	t.Helper()
	ctx := context.Background()

	var id string
	if err := db.QueryRowContext(ctx, `INSERT INTO hackathons DEFAULT VALUES RETURNING id`).Scan(&id); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if _, err := db.ExecContext(context.Background(), `DELETE FROM hackathons WHERE id = $1`, id); err != nil {
			t.Error(err)
		}
	})
	return id
}

func TestIntegrationSettingsArePerHackathon(t *testing.T) {
	db := integrationDB(t)
	// Closed by a cleanup, not defer: cleanups run after defers, and
	// otherHackathon's cleanup still needs the connection.
	t.Cleanup(func() { db.Close() })
	ctx := context.Background()
	other := otherHackathon(t, db)
	s := newSettingsStore(db)

	// A key the current hackathon doesn't have: settings keep UNIQUE (key)
	// until a second hackathon can be created.
	const key = "integration_per_hackathon"
	if _, err := db.ExecContext(ctx, `DELETE FROM settings WHERE key = $1`, key); err != nil {
		t.Fatal(err)
	}

	if err := s.setSetting(WithHackathon(ctx, other), key, "other"); err != nil {
		t.Fatal(err)
	}

	if _, found, err := s.getCachedRaw(ctx, key); err != nil || found {
		t.Fatalf("current hackathon read (found=%v, err=%v), want no row", found, err)
	}
	raw, found, err := s.getCachedRaw(WithHackathon(ctx, other), key)
	if err != nil || !found || string(raw) != `"other"` {
		t.Fatalf("other hackathon read (%q, %v, %v), want \"other\"", raw, found, err)
	}

	got, err := s.GetMany(WithHackathon(ctx, other), key)
	if err != nil || string(got[key]) != `"other"` {
		t.Fatalf("GetMany in other hackathon got (%q, %v)", got[key], err)
	}
}

func TestIntegrationUpdateRoleIsPerHackathon(t *testing.T) {
	db := integrationDB(t)
	// Closed by a cleanup, not defer: cleanups run after defers, and
	// otherHackathon's cleanup still needs the connection.
	t.Cleanup(func() { db.Close() })
	seedIntegration(t, db)
	ctx := context.Background()
	other := otherHackathon(t, db)
	users := &UsersStore{db: db}
	const alice = "11111111-1111-1111-1111-111111111111"

	roleRow := func(hackathon string) string {
		t.Helper()
		var role string
		err := db.QueryRowContext(ctx,
			`SELECT role FROM hackathon_roles WHERE hackathon_id = $1 AND user_id = $2`, hackathon, alice).Scan(&role)
		if errors.Is(err, sql.ErrNoRows) {
			return ""
		}
		if err != nil {
			t.Fatal(err)
		}
		return role
	}
	current, err := currentHackathonID(ctx, db)
	if err != nil {
		t.Fatal(err)
	}

	// Admin in the current hackathon: a row there, and users.role mirrors it.
	u, err := users.UpdateRole(ctx, alice, RoleAdmin)
	if err != nil {
		t.Fatal(err)
	}
	if u.Role != RoleAdmin || roleRow(current) != "admin" {
		t.Fatalf("after admin: users.role=%s row=%q", u.Role, roleRow(current))
	}

	// Sponsor in another hackathon: its own row; the mirror stays on the current one.
	u, err = users.UpdateRole(WithHackathon(ctx, other), alice, RoleSponsor)
	if err != nil {
		t.Fatal(err)
	}
	if u.Role != RoleAdmin || roleRow(other) != "sponsor" || roleRow(current) != "admin" {
		t.Fatalf("after other-hackathon sponsor: users.role=%s current=%q other=%q", u.Role, roleRow(current), roleRow(other))
	}

	// Super admin is global and wins over any row.
	if u, err = users.UpdateRole(ctx, alice, RoleSuperAdmin); err != nil || u.Role != RoleSuperAdmin {
		t.Fatalf("after super admin: role=%v err=%v", u, err)
	}

	// Back to hacker: the current row goes, super admin is taken away, and the
	// other hackathon keeps its role.
	if u, err = users.UpdateRole(ctx, alice, RoleHacker); err != nil || u.Role != RoleHacker {
		t.Fatalf("after hacker: role=%v err=%v", u, err)
	}
	if roleRow(current) != "" || roleRow(other) != "sponsor" {
		t.Fatalf("after hacker: current=%q other=%q", roleRow(current), roleRow(other))
	}

	if _, err := users.UpdateRole(ctx, "99999999-9999-9999-9999-999999999999", RoleAdmin); !errors.Is(err, ErrNotFound) {
		t.Fatalf("unknown user: got %v, want ErrNotFound", err)
	}
}

func TestIntegrationCreateSponsorGetsHackathonRole(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	seedIntegration(t, db)
	ctx := context.Background()

	user := &User{SuperTokensUserID: "st-sponsor", Email: "recruiter@example.com", Role: RoleSponsor, AuthMethod: AuthMethodPasswordless}
	if err := (&UsersStore{db: db}).Create(ctx, user); err != nil {
		t.Fatal(err)
	}

	var role string
	if err := db.QueryRowContext(ctx, `
		SELECT hr.role FROM hackathon_roles hr JOIN hackathons h ON h.id = hr.hackathon_id AND h.is_current
		WHERE hr.user_id = $1`, user.ID).Scan(&role); err != nil {
		t.Fatalf("no sponsor row in the current hackathon: %v", err)
	}
	if role != "sponsor" {
		t.Fatalf("got role %q, want sponsor", role)
	}
}

func TestIntegrationListHackathons(t *testing.T) {
	db := integrationDB(t)
	// Closed by a cleanup, not defer: cleanups run after defers, and
	// otherHackathon's cleanup still needs the connection.
	t.Cleanup(func() { db.Close() })
	ctx := context.Background()
	other := otherHackathon(t, db)
	s := &HackathonStore{db: db}

	current, err := s.CurrentID(ctx)
	if err != nil {
		t.Fatal(err)
	}

	list, err := s.List(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(list) < 2 || list[0].ID != current || !list[0].IsCurrent {
		t.Fatalf("current hackathon is not listed first: %+v", list)
	}
	for _, h := range list[1:] {
		if h.IsCurrent {
			t.Fatalf("two current hackathons: %+v", list)
		}
		if h.ID == other && h.Name != "" {
			t.Fatalf("a hackathon with no name setting got %q", h.Name)
		}
	}
}

func TestIntegrationApplicationsArePerHackathon(t *testing.T) {
	db := integrationDB(t)
	t.Cleanup(func() { db.Close() })
	seedIntegration(t, db)
	ctx := context.Background()
	other := otherHackathon(t, db)
	inOther := WithHackathon(ctx, other)

	// Dave applied, was accepted and RSVP'd, queued as a walk-in, and was
	// reviewed only in the other hackathon.
	const (
		dave    = "55555555-5555-5555-5555-555555555555"
		daveApp = "aaaaaaaa-0000-0000-0000-000000000005"
		admin   = "44444444-4444-4444-4444-444444444444"
	)
	for _, stmt := range []struct {
		sql  string
		args []any
	}{
		{`INSERT INTO users (id, supertokens_user_id, email, role) VALUES ($1, 'st-5', 'dave@example.com', 'hacker')`,
			[]any{dave}},
		{`INSERT INTO applications (id, hackathon_id, user_id, status, released_status, rsvp_status, responses, submitted_at)
		  VALUES ($1, $2, $3, 'accepted', 'accepted', 'confirmed', '{"first_name":"Dave"}', NOW())`,
			[]any{daveApp, other, dave}},
		{`INSERT INTO walk_ins (hackathon_id, user_id) VALUES ($1, $2)`, []any{other, dave}},
		{`INSERT INTO application_reviews (application_id, admin_id, vote, reviewed_at) VALUES ($1, $2, 'accept', NOW())`,
			[]any{daveApp, admin}},
		{`INSERT INTO decision_releases (hackathon_id, audience, statuses) VALUES ($1, 'everyone', '{accepted}')`,
			[]any{other}},
	} {
		if _, err := db.ExecContext(ctx, stmt.sql, stmt.args...); err != nil {
			t.Fatalf("%v\n%s", err, stmt.sql)
		}
	}

	apps := &ApplicationsStore{db: db}
	if _, err := apps.GetByUserID(ctx, dave); !errors.Is(err, ErrNotFound) {
		t.Errorf("current GetByUserID(dave) err = %v, want ErrNotFound", err)
	}
	if a, err := apps.GetByUserID(inOther, dave); err != nil || a.ID != daveApp {
		t.Errorf("other GetByUserID(dave) = (%v, %v), want %s", a, err, daveApp)
	}
	if _, err := apps.SetStatus(ctx, daveApp, StatusRejected); !errors.Is(err, ErrNotFound) {
		t.Errorf("current SetStatus(dave's app) err = %v, want ErrNotFound", err)
	}
	if stats, err := apps.GetStats(ctx); err != nil || stats.TotalApplications != 3 {
		t.Errorf("current GetStats = (%+v, %v), want 3 applications", stats, err)
	}
	if stats, err := apps.GetStats(inOther); err != nil || stats.TotalApplications != 1 {
		t.Errorf("other GetStats = (%+v, %v), want 1 application", stats, err)
	}
	listed, err := apps.List(ctx, ApplicationListFilters{}, nil, DirectionForward, 50)
	if err != nil {
		t.Fatal(err)
	}
	for _, a := range listed.Applications {
		if a.ID == daveApp {
			t.Error("current List includes the other hackathon's application")
		}
	}

	walkIns := &WalkInsStore{db: db}
	if st, err := walkIns.State(ctx, dave); err != nil || st != WalkInNone {
		t.Errorf("current walk-in State(dave) = (%v, %v), want none", st, err)
	}
	if st, err := walkIns.State(inOther, dave); err != nil || st != WalkInQueued {
		t.Errorf("other walk-in State(dave) = (%v, %v), want queued", st, err)
	}

	// Other areas' RSVP gate reads this hackathon's application.
	hardware := &HardwareStore{db: db}
	if e, err := hardware.Eligibility(ctx, dave); err != nil || e.Member {
		t.Errorf("current hardware Eligibility(dave) = (%+v, %v), want not a member", e, err)
	}
	if e, err := hardware.Eligibility(inOther, dave); err != nil || !e.Member {
		t.Errorf("other hardware Eligibility(dave) = (%+v, %v), want a member", e, err)
	}

	reviews := &ApplicationReviewsStore{db: db}
	completed := func(ctx context.Context) int {
		t.Helper()
		board, err := reviews.GetLeaderboard(ctx)
		if err != nil {
			t.Fatal(err)
		}
		for _, r := range board {
			if r.AdminID == admin {
				return r.Completed
			}
		}
		t.Fatal("admin missing from the leaderboard")
		return 0
	}
	if n := completed(ctx); n != 0 {
		t.Errorf("current leaderboard: admin completed %d, want 0", n)
	}
	if n := completed(inOther); n != 1 {
		t.Errorf("other leaderboard: admin completed %d, want 1", n)
	}

	releases := &DecisionReleasesStore{db: db}
	if list, err := releases.List(ctx); err != nil || len(list) != 0 {
		t.Errorf("current releases = (%d, %v), want none", len(list), err)
	}
	if list, err := releases.List(inOther); err != nil || len(list) != 1 {
		t.Errorf("other releases = (%d, %v), want 1", len(list), err)
	}
}

func TestIntegrationEventAreasArePerHackathon(t *testing.T) {
	db := integrationDB(t)
	t.Cleanup(func() { db.Close() })
	seedIntegration(t, db)
	ctx := context.Background()
	if _, err := db.ExecContext(ctx, `TRUNCATE sponsors, schedule, chat_facts, directory_memberships CASCADE`); err != nil {
		t.Fatal(err)
	}
	other := otherHackathon(t, db)
	inOther := WithHackathon(ctx, other)
	const alice = "11111111-1111-1111-1111-111111111111"

	// Everything below happens in the other hackathon only.
	if err := (&ScansStore{db: db}).Create(inOther, &Scan{UserID: alice, ScanType: "check_in"}); err != nil {
		t.Fatal(err)
	}
	if _, err := (&TeamsStore{db: db}).Create(inOther, alice, "Other Team"); err != nil {
		t.Fatal(err)
	}
	if err := (&SponsorsStore{db: db}).Create(inOther, &Sponsor{Name: "Acme"}); err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	if err := (&ScheduleStore{db: db}).Create(inOther, &ScheduleItem{EventName: "Opening", StartTime: now, EndTime: now.Add(time.Hour), Tags: StringArray{}}); err != nil {
		t.Fatal(err)
	}
	if err := (&ChatFactsStore{db: db}).Create(inOther, &ChatFact{Text: "Doors open at 9."}); err != nil {
		t.Fatal(err)
	}
	dir := &DirectoryStore{db: db}
	if err := dir.MarkWelcomed(inOther, alice); err != nil {
		t.Fatal(err)
	}

	for _, c := range []struct {
		ctx  context.Context
		name string
		want bool
	}{{ctx, "current", false}, {inOther, "other", true}} {
		if in, err := (&ScansStore{db: db}).HasCheckIn(c.ctx, alice, []string{"check_in"}); err != nil || in != c.want {
			t.Errorf("%s HasCheckIn = (%v, %v), want %v", c.name, in, err, c.want)
		}
		if _, err := (&TeamsStore{db: db}).GetForUser(c.ctx, alice); (err == nil) != c.want ||
			(err != nil && !errors.Is(err, ErrNotFound)) {
			t.Errorf("%s GetForUser err = %v, want a team: %v", c.name, err, c.want)
		}
		sponsors, err := (&SponsorsStore{db: db}).List(c.ctx)
		if err != nil || (len(sponsors) == 1) != c.want {
			t.Errorf("%s sponsors = (%d, %v), want one: %v", c.name, len(sponsors), err, c.want)
		}
		items, err := (&ScheduleStore{db: db}).List(c.ctx)
		if err != nil || (len(items) == 1) != c.want {
			t.Errorf("%s schedule = (%d, %v), want one: %v", c.name, len(items), err, c.want)
		}
		facts, err := (&ChatFactsStore{db: db}).List(c.ctx)
		if err != nil || (len(facts) == 1) != c.want {
			t.Errorf("%s chat facts = (%d, %v), want one: %v", c.name, len(facts), err, c.want)
		}
		if st, err := dir.GetStatus(c.ctx, alice); err != nil || st.Welcomed != c.want {
			t.Errorf("%s directory welcomed = (%+v, %v), want %v", c.name, st, err, c.want)
		}
	}
}
