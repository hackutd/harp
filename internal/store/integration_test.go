package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"os"
	"reflect"
	"testing"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"
)

// These exercise the hand-written SQL against a real PostgreSQL instance. The
// query builders in this package are otherwise untested -- the handler suite
// runs entirely on MockStore -- so a syntax or semantics error in a query
// would ship unnoticed. CI runs them in the db-integration job against a
// throwaway Postgres service container.
//
// They are skipped unless HARP_TEST_DSN points at a database migrated to the
// current version, and they TRUNCATE the tables they use, so point them at a
// scratch database rather than your dev one:
//
//	createdb harp_test && migrate -path cmd/migrate/migrations -database "$HARP_TEST_DSN" up
//	HARP_TEST_DSN="postgres://admin:adminpassword@localhost:5432/harp_test?sslmode=disable" go test ./internal/store/
func integrationDB(t *testing.T) *sql.DB {
	dsn := os.Getenv("HARP_TEST_DSN")
	if dsn == "" {
		t.Skip("HARP_TEST_DSN not set; skipping database integration tests")
	}
	db, err := sql.Open("pgx", dsn)
	if err != nil {
		t.Fatal(err)
	}
	return db
}

func seedIntegration(t *testing.T, db *sql.DB) {
	t.Helper()
	ctx := context.Background()
	stmts := []string{
		`TRUNCATE applications, application_reviews, walk_ins, users, teams CASCADE`,
		`INSERT INTO users (id, supertokens_user_id, email, role) VALUES
		  ('11111111-1111-1111-1111-111111111111','st-1','alice@example.com','hacker'),
		  ('22222222-2222-2222-2222-222222222222','st-2','bob@example.com','hacker'),
		  ('33333333-3333-3333-3333-333333333333','st-3','carol@example.com','hacker'),
		  ('44444444-4444-4444-4444-444444444444','st-a','admin@example.com','admin')`,
		`INSERT INTO applications (id, user_id, status, responses, submitted_at, accept_votes, travel_status, travel_yes_votes, rsvp_status, travel_rsvp_status, travel_receipt_paths, travel_approved_amount_cents) VALUES
		  ('aaaaaaaa-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','accepted',
		     '{"first_name":"Alice","last_name":"Ng","travel_estimated_cost":250.5}', NOW(), 3, 'approved', 2, 'confirmed', 'pending', ARRAY['p/1.pdf'], 20000),
		  ('aaaaaaaa-0000-0000-0000-000000000002','22222222-2222-2222-2222-222222222222','submitted',
		     '{"first_name":"Bob","last_name":"Lee","travel_estimated_cost":1e20}', NOW(), 1, 'pending', 1, 'pending', 'pending', '{}', NULL),
		  ('aaaaaaaa-0000-0000-0000-000000000003','33333333-3333-3333-3333-333333333333','draft',
		     '{"first_name":"Carol","last_name":"Diaz"}', NULL, 0, 'not_requested', 0, 'pending', 'pending', '{}', NULL)`,
		`INSERT INTO walk_ins (user_id, promoted_at, promoted_by) VALUES
		  ('33333333-3333-3333-3333-333333333333', NOW(), '44444444-4444-4444-4444-444444444444')`,
		`INSERT INTO application_reviews (id, application_id, admin_id) VALUES
		  ('bbbbbbbb-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000002','44444444-4444-4444-4444-444444444444'),
		  ('bbbbbbbb-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-000000000003','44444444-4444-4444-4444-444444444444')`,
	}
	for _, s := range stmts {
		if _, err := db.ExecContext(ctx, s); err != nil {
			t.Fatalf("seed failed: %v\n%s", err, s)
		}
	}
}

func TestIntegrationWalkInsState(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	seedIntegration(t, db)

	s := &WalkInsStore{db: db}
	ctx := context.Background()
	const (
		bobID   = "22222222-2222-2222-2222-222222222222"
		aliceID = "11111111-1111-1111-1111-111111111111"
		adminID = "44444444-4444-4444-4444-444444444444"
	)

	state, err := s.State(ctx, bobID)
	if err != nil {
		t.Fatal(err)
	}
	if state != WalkInNone {
		t.Fatalf("user state before enqueue = %v, want WalkInNone", state)
	}

	inserted, _, err := s.Enqueue(ctx, bobID)
	if err != nil {
		t.Fatal(err)
	}
	if !inserted {
		t.Fatal("Enqueue did not insert the user")
	}
	state, err = s.State(ctx, bobID)
	if err != nil {
		t.Fatal(err)
	}
	if state != WalkInQueued {
		t.Fatalf("user state after enqueue = %v, want WalkInQueued", state)
	}

	promoted, err := s.PromoteNext(ctx, 1, adminID)
	if err != nil {
		t.Fatal(err)
	}
	if len(promoted) != 1 || promoted[0].ID != bobID {
		t.Fatalf("PromoteNext returned %+v, want user %s", promoted, bobID)
	}
	state, err = s.State(ctx, bobID)
	if err != nil {
		t.Fatal(err)
	}
	if state != WalkInPromoted {
		t.Fatalf("user state after promotion = %v, want WalkInPromoted", state)
	}

	state, err = s.State(ctx, aliceID)
	if err != nil {
		t.Fatal(err)
	}
	if state != WalkInNone {
		t.Fatalf("never-enqueued user state = %v, want WalkInNone", state)
	}
}

// An accepted hacker who never confirmed their RSVP can't check in, so the
// walk-in scan queues them: waitlisted while they wait, then accepted and past
// the RSVP gate as a promoted walk-in.
func TestIntegrationWalkInsEnqueueUnclaimedAcceptance(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	seedIntegration(t, db)
	ctx := context.Background()
	const (
		aliceID = "11111111-1111-1111-1111-111111111111"
		adminID = "44444444-4444-4444-4444-444444444444"
	)
	if _, err := db.ExecContext(ctx,
		`UPDATE applications SET rsvp_status = 'pending' WHERE user_id = $1`, aliceID); err != nil {
		t.Fatal(err)
	}

	walkIns := &WalkInsStore{db: db}
	apps := &ApplicationsStore{db: db}

	inserted, position, err := walkIns.Enqueue(ctx, aliceID)
	if err != nil {
		t.Fatal(err)
	}
	if !inserted || position != 1 {
		t.Fatalf("Enqueue = (%v, %d), want (true, 1)", inserted, position)
	}
	e, err := apps.GetCheckInEligibility(ctx, aliceID)
	if err != nil {
		t.Fatal(err)
	}
	if e.Status != StatusWaitlisted || e.PromotedWalkIn {
		t.Fatalf("queued eligibility = %+v, want waitlisted and not promoted", *e)
	}

	if _, err := walkIns.PromoteNext(ctx, 1, adminID); err != nil {
		t.Fatal(err)
	}
	e, err = apps.GetCheckInEligibility(ctx, aliceID)
	if err != nil {
		t.Fatal(err)
	}
	want := CheckInEligibility{Status: StatusAccepted, RSVPStatus: RSVPPending, PromotedWalkIn: true}
	if *e != want {
		t.Fatalf("promoted eligibility = %+v, want %+v", *e, want)
	}
}

func TestIntegrationWalkInsPosition(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	seedIntegration(t, db)

	ctx := context.Background()
	_, err := db.ExecContext(ctx, `
		INSERT INTO walk_ins (user_id, queued_at) VALUES
			('11111111-1111-1111-1111-111111111111', '2026-01-01T00:00:00Z'),
			('22222222-2222-2222-2222-222222222222', '2026-01-02T00:00:00Z')`)
	if err != nil {
		t.Fatal(err)
	}

	s := &WalkInsStore{db: db}
	for _, tc := range []struct {
		name            string
		userID          string
		wantPosition    int
		wantQueueLength int
	}{
		{name: "first queued user", userID: "11111111-1111-1111-1111-111111111111", wantPosition: 1, wantQueueLength: 2},
		{name: "second queued user", userID: "22222222-2222-2222-2222-222222222222", wantPosition: 2, wantQueueLength: 2},
		{name: "promoted user", userID: "33333333-3333-3333-3333-333333333333"},
		{name: "never-enqueued user", userID: "44444444-4444-4444-4444-444444444444"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			position, length, err := s.Position(ctx, tc.userID)
			if err != nil {
				t.Fatal(err)
			}
			if position != tc.wantPosition || length != tc.wantQueueLength {
				t.Fatalf("Position() = (%d, %d), want (%d, %d)", position, length, tc.wantPosition, tc.wantQueueLength)
			}
		})
	}
}

func TestIntegrationList(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	seedIntegration(t, db)
	s := &ApplicationsStore{db: db}
	ctx := context.Background()

	accepted := StatusAccepted
	travelApproved := TravelApproved
	rsvpConfirmed := RSVPConfirmed
	rsvpPending := RSVPPending
	yes, no := true, false
	search := "ali"

	cases := []struct {
		name    string
		filters ApplicationListFilters
		want    int
	}{
		{"no filters", ApplicationListFilters{}, 3},
		{"status", ApplicationListFilters{Status: &accepted}, 1},
		{"travel status", ApplicationListFilters{TravelStatus: &travelApproved}, 1},
		{"rsvp status", ApplicationListFilters{RSVPStatus: &rsvpConfirmed}, 1},
		{"travel rsvp status", ApplicationListFilters{TravelRSVPStatus: &rsvpPending}, 3},
		{"has receipts", ApplicationListFilters{HasReceipts: &yes}, 1},
		{"no receipts", ApplicationListFilters{HasReceipts: &no}, 2},
		{"travel requested", ApplicationListFilters{TravelRequested: &yes}, 2},
		{"travel not requested", ApplicationListFilters{TravelRequested: &no}, 1},
		{"search", ApplicationListFilters{Search: &search}, 1},
		{"vote sort", ApplicationListFilters{SortBy: SortByAcceptVotes}, 3},
		{"travel vote sort", ApplicationListFilters{SortBy: SortByTravelYesVotes}, 3},
		{"combined", ApplicationListFilters{Status: &accepted, TravelStatus: &travelApproved, HasReceipts: &yes, TravelRequested: &yes, SortBy: SortByTravelYesVotes}, 1},
	}

	for _, tc := range cases {
		res, err := s.List(ctx, tc.filters, nil, DirectionForward, 50)
		if err != nil {
			t.Fatalf("%s: %v", tc.name, err)
		}
		if len(res.Applications) != tc.want {
			t.Errorf("%s: got %d rows, want %d", tc.name, len(res.Applications), tc.want)
		}
	}

	// Overflow guard: Bob's 1e20 estimate must read as NULL, not blow up.
	res, err := s.List(ctx, ApplicationListFilters{}, nil, DirectionForward, 50)
	if err != nil {
		t.Fatal(err)
	}
	for _, item := range res.Applications {
		switch *item.FirstName {
		case "Alice":
			if item.EstimatedTravelCostCents == nil || *item.EstimatedTravelCostCents != 25050 {
				t.Errorf("Alice cents = %v, want 25050", item.EstimatedTravelCostCents)
			}
		case "Bob":
			if item.EstimatedTravelCostCents != nil {
				t.Errorf("Bob cents = %v, want nil (out of range)", *item.EstimatedTravelCostCents)
			}
		}
	}
}

func TestIntegrationPagination(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	seedIntegration(t, db)
	s := &ApplicationsStore{db: db}
	ctx := context.Background()

	for _, sortBy := range []ApplicationSortBy{SortByCreatedAt, SortByAcceptVotes, SortByTravelYesVotes} {
		f := ApplicationListFilters{SortBy: sortBy}
		page1, err := s.List(ctx, f, nil, DirectionForward, 2)
		if err != nil {
			t.Fatalf("%s page1: %v", sortBy, err)
		}
		if len(page1.Applications) != 2 || !page1.HasMore || page1.NextCursor == nil {
			t.Fatalf("%s page1: got %d rows hasMore=%v cursor=%v", sortBy, len(page1.Applications), page1.HasMore, page1.NextCursor)
		}
		cur, err := DecodeCursor(*page1.NextCursor)
		if err != nil {
			t.Fatal(err)
		}
		page2, err := s.List(ctx, f, cur, DirectionForward, 2)
		if err != nil {
			t.Fatalf("%s page2: %v", sortBy, err)
		}
		if len(page2.Applications) != 1 {
			t.Errorf("%s page2: got %d rows, want 1", sortBy, len(page2.Applications))
		}
		if page2.Applications[0].ID == page1.Applications[0].ID {
			t.Errorf("%s page2 repeated page1 row", sortBy)
		}
		// Walk back.
		back, err := s.List(ctx, f, cur, DirectionBackward, 2)
		if err != nil {
			t.Fatalf("%s backward: %v", sortBy, err)
		}
		if len(back.Applications) == 0 {
			t.Errorf("%s backward returned nothing", sortBy)
		}
	}
}

func TestIntegrationFormOperationsStats(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	seedIntegration(t, db)
	s := &ApplicationsStore{db: db}

	stats, err := s.GetFormOperationsStats(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if stats.Applications.Started != 3 {
		t.Errorf("started = %d, want 3", stats.Applications.Started)
	}
	if stats.Travel.Requested != 2 {
		t.Errorf("travel requested = %d, want 2", stats.Travel.Requested)
	}
	// Alice 25050 counts; Bob's out-of-range estimate contributes nothing.
	if stats.Travel.RequestedEstimateCents != 25050 {
		t.Errorf("requested estimate = %d, want 25050", stats.Travel.RequestedEstimateCents)
	}
	if stats.Travel.ApprovedAmountCents != 20000 {
		t.Errorf("approved = %d, want 20000", stats.Travel.ApprovedAmountCents)
	}
	if stats.Travel.PeopleWithReceipts != 1 || stats.Travel.ReceiptFiles != 1 {
		t.Errorf("receipts = %d people / %d files, want 1/1", stats.Travel.PeopleWithReceipts, stats.Travel.ReceiptFiles)
	}
}

func TestIntegrationTimeline(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	seedIntegration(t, db)
	s := &ApplicationsStore{db: db}
	ctx := context.Background()

	// Times straddle UTC midnight so the two zones bucket them differently.
	stmts := []string{
		`UPDATE applications SET created_at = '2026-09-01 03:00Z', submitted_at = '2026-09-02 15:00Z' WHERE id = 'aaaaaaaa-0000-0000-0000-000000000001'`,
		`UPDATE applications SET created_at = '2026-09-01 15:00Z', submitted_at = '2026-09-01 20:00Z' WHERE id = 'aaaaaaaa-0000-0000-0000-000000000002'`,
		`UPDATE applications SET created_at = '2026-09-02 01:00Z' WHERE id = 'aaaaaaaa-0000-0000-0000-000000000003'`,
	}
	for _, stmt := range stmts {
		if _, err := db.ExecContext(ctx, stmt); err != nil {
			t.Fatalf("update failed: %v\n%s", err, stmt)
		}
	}

	cases := []struct {
		tz   string
		want []ApplicationTimelinePoint
	}{
		{"UTC", []ApplicationTimelinePoint{
			{Date: "2026-09-01", Started: 2, Submitted: 1},
			{Date: "2026-09-02", Started: 1, Submitted: 1},
		}},
		{"America/Chicago", []ApplicationTimelinePoint{
			{Date: "2026-08-31", Started: 1, Submitted: 0},
			{Date: "2026-09-01", Started: 2, Submitted: 1},
			{Date: "2026-09-02", Started: 0, Submitted: 1},
		}},
	}
	for _, tc := range cases {
		got, err := s.GetTimeline(ctx, tc.tz)
		if err != nil {
			t.Fatalf("%s: %v", tc.tz, err)
		}
		if !reflect.DeepEqual(got, tc.want) {
			t.Errorf("%s: got %+v, want %+v", tc.tz, got, tc.want)
		}
	}

	if _, err := s.GetTimeline(ctx, "Mars/Olympus"); !errors.Is(err, ErrInvalidTimezone) {
		t.Errorf("unknown zone: err = %v, want ErrInvalidTimezone", err)
	}
}

func TestIntegrationSubmitVote(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	seedIntegration(t, db)
	s := &ApplicationReviewsStore{db: db}
	ctx := context.Background()
	admin := "44444444-4444-4444-4444-444444444444"
	travelReview := "bbbbbbbb-0000-0000-0000-000000000001" // app 2, travel_status = pending
	plainReview := "bbbbbbbb-0000-0000-0000-000000000002"  // app 3, not_requested
	yes := true

	if _, err := s.SubmitVote(ctx, plainReview, admin, ReviewVoteAccept, nil, nil); err != nil {
		t.Errorf("plain vote: %v", err)
	}
	if _, err := s.SubmitVote(ctx, travelReview, admin, ReviewVoteAccept, &yes, nil); err != nil {
		t.Errorf("travel vote: %v", err)
	}
	if _, err := s.SubmitVote(ctx, plainReview, admin, ReviewVoteAccept, &yes, nil); err != ErrVoteNotApplied {
		t.Errorf("travel vote on non-travel app: got %v, want ErrVoteNotApplied", err)
	}
	if _, err := s.SubmitVote(ctx, travelReview, admin, ReviewVoteAccept, nil, nil); err != ErrVoteNotApplied {
		t.Errorf("missing travel vote: got %v, want ErrVoteNotApplied", err)
	}
	if _, err := s.SubmitVote(ctx, "bbbbbbbb-0000-0000-0000-00000000ffff", admin, ReviewVoteAccept, nil, nil); err != ErrVoteNotApplied {
		t.Errorf("unknown review: got %v, want ErrVoteNotApplied", err)
	}
}

func TestIntegrationReviewQueueToleratesBadNumbers(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	seedIntegration(t, db)
	s := &ApplicationReviewsStore{db: db}
	ctx := context.Background()
	admin := "44444444-4444-4444-4444-444444444444"

	// responses is free-text JSONB, so age can hold a decimal or an out-of-range
	// value. A bare ::smallint cast would fail the whole query and 500 the
	// grading queue for every admin; these must read as NULL instead.
	if _, err := db.ExecContext(ctx, `
		UPDATE applications
		SET responses = responses || '{"age":"20.5","hackathons_attended":"99999"}'
		WHERE id = 'aaaaaaaa-0000-0000-0000-000000000002'
	`); err != nil {
		t.Fatal(err)
	}

	pending, err := s.GetPendingByAdminID(ctx, admin)
	if err != nil {
		t.Fatalf("GetPendingByAdminID: %v", err)
	}
	if len(pending) == 0 {
		t.Fatal("expected pending reviews")
	}
	for _, r := range pending {
		if r.ApplicationID == "aaaaaaaa-0000-0000-0000-000000000002" && r.Age != nil {
			t.Errorf("age = %v, want nil for an unparseable value", *r.Age)
		}
	}

	if _, err := db.ExecContext(ctx, `
		UPDATE application_reviews SET vote = 'accept', reviewed_at = NOW()
		WHERE id = 'bbbbbbbb-0000-0000-0000-000000000001'
	`); err != nil {
		t.Fatal(err)
	}
	if _, err := s.GetCompletedByAdminID(ctx, admin); err != nil {
		t.Fatalf("GetCompletedByAdminID: %v", err)
	}
}

func TestIntegrationSettingsCache(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	s := newSettingsStore(db)
	ctx := context.Background()

	if err := s.SetRSVPEnabled(ctx, false); err != nil {
		t.Fatal(err)
	}
	got, err := s.GetRSVPEnabled(ctx)
	if err != nil || got {
		t.Fatalf("after set false: %v %v", got, err)
	}
	if err := s.SetRSVPEnabled(ctx, true); err != nil {
		t.Fatal(err)
	}
	got, err = s.GetRSVPEnabled(ctx)
	if err != nil || !got {
		t.Fatalf("write did not invalidate: got %v err %v", got, err)
	}

	many, err := s.GetMany(ctx, SettingsKeyRSVPEnabled, SettingsKeyApplicationsEnabled, "definitely_missing_key")
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := many["definitely_missing_key"]; ok {
		t.Error("GetMany returned a key that has no row")
	}
	if _, ok := many[SettingsKeyRSVPEnabled]; !ok {
		t.Error("GetMany missed rsvp_enabled")
	}
}

// TestIntegrationPriorityDeadline covers the stored deadline round trip and the
// per-status count of applications submitted by it.
func TestIntegrationPriorityDeadline(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	seedIntegration(t, db)
	settings := newSettingsStore(db)
	apps := &ApplicationsStore{db: db}
	ctx := context.Background()

	deadline := time.Now().Add(time.Hour).In(time.FixedZone("CDT", -5*60*60)).Truncate(time.Millisecond)
	if err := settings.SetPriorityDeadline(ctx, &deadline); err != nil {
		t.Fatal(err)
	}
	got, err := settings.GetPriorityDeadline(ctx)
	if err != nil || got == nil || !got.Equal(deadline) {
		t.Fatalf("round trip: got %v err %v, want %v", got, err, deadline)
	}
	if _, offset := got.Zone(); offset != -5*60*60 {
		t.Errorf("offset = %d, want the saved -05:00", offset)
	}

	counts, err := apps.CountSubmittedByStatus(ctx, deadline)
	if err != nil {
		t.Fatal(err)
	}
	want := map[ApplicationStatus]int{StatusAccepted: 1, StatusSubmitted: 1}
	if !reflect.DeepEqual(counts, want) {
		t.Errorf("counts = %v, want %v (the draft has never been submitted)", counts, want)
	}

	counts, err = apps.CountSubmittedByStatus(ctx, time.Now().Add(-time.Hour))
	if err != nil {
		t.Fatal(err)
	}
	if len(counts) != 0 {
		t.Errorf("counts before every submission = %v, want none", counts)
	}

	if err := settings.SetPriorityDeadline(ctx, nil); err != nil {
		t.Fatal(err)
	}
	got, err = settings.GetPriorityDeadline(ctx)
	if err != nil || got != nil {
		t.Fatalf("after clear: got %v err %v, want nil", got, err)
	}
}

// TestIntegrationRestoreDefaultFormSchema covers the write behind the
// resetschema command: the upsert reaches a key that has no row yet, replaces
// one that does, and drops the cached copy on the way out.
func TestIntegrationRestoreDefaultFormSchema(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	s := newSettingsStore(db)
	ctx := context.Background()

	edited := []ApplicationSchemaField{{ID: "only_field", Type: "text", Label: "Only Field"}}
	if err := s.UpdateApplicationSchema(ctx, edited); err != nil {
		t.Fatal(err)
	}

	if err := s.RestoreDefaultFormSchema(ctx, SettingsKeyApplicationSchema); err != nil {
		t.Fatal(err)
	}

	want, err := DefaultFormSchemaFields(SettingsKeyApplicationSchema)
	if err != nil {
		t.Fatal(err)
	}

	got, err := s.GetApplicationSchema(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("restored schema has %d field(s), want the %d shipped default(s)", len(got), len(want))
	}

	if err := s.RestoreDefaultFormSchema(ctx, "not_a_form_schema"); err == nil {
		t.Error("expected an error for a key with no shipped default")
	}
}

// seedIntegrationDeletion layers the rows a user deletion has to reason about on
// top of seedIntegration: the admin has reviewed two applications, checked Alice
// in, and scheduled a notification, and both they and Alice carry a
// review_assignment_toggle entry and uploaded files.
func seedIntegrationDeletion(t *testing.T, db *sql.DB) {
	t.Helper()
	ctx := context.Background()
	stmts := []string{
		`INSERT INTO scans (id, user_id, scan_type, scanned_by, points) VALUES
		  ('cccccccc-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','check_in','44444444-4444-4444-4444-444444444444',5),
		  ('cccccccc-0000-0000-0000-000000000002','22222222-2222-2222-2222-222222222222','check_in','44444444-4444-4444-4444-444444444444',5),
		  ('cccccccc-0000-0000-0000-000000000003','11111111-1111-1111-1111-111111111111','lunch','44444444-4444-4444-4444-444444444444',0)`,
		`INSERT INTO scheduled_notifications (id, title, body, scheduled_at, created_by) VALUES
		  ('dddddddd-0000-0000-0000-000000000001','Doors open','Come on in', NOW() + interval '1 hour','44444444-4444-4444-4444-444444444444')`,
		`UPDATE applications SET resume_path = 'hackathons/test/resumes/11111111-1111-1111-1111-111111111111/abc.pdf'
		   WHERE user_id = '11111111-1111-1111-1111-111111111111'`,
		`INSERT INTO settings (key, value) VALUES ('review_assignment_toggle',
		  '[{"id":"44444444-4444-4444-4444-444444444444","enabled":true},{"id":"11111111-1111-1111-1111-111111111111","enabled":false}]'::jsonb)
		  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
		`INSERT INTO settings (key, value) VALUES ('scan_stats', '{"check_in":99,"lunch":99}'::jsonb)
		  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
	}
	for _, s := range stmts {
		if _, err := db.ExecContext(ctx, s); err != nil {
			t.Fatalf("seed failed: %v\n%s", err, s)
		}
	}
}

func TestIntegrationDeleteAdmin(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	seedIntegration(t, db)
	seedIntegrationDeletion(t, db)

	s := &UsersStore{db: db}
	ctx := context.Background()
	const adminID = "44444444-4444-4444-4444-444444444444"

	// scheduled_notifications.created_by used to be ON DELETE RESTRICT, which
	// made every staff account with a scheduled notification undeletable.
	paths, err := s.Delete(ctx, adminID)
	if err != nil {
		t.Fatalf("deleting the admin failed: %v", err)
	}
	if len(paths.Resumes) != 0 || len(paths.TravelReceipts) != 0 {
		t.Errorf("admin has no uploads, got %+v", paths)
	}

	// The scans they performed belong to the hackers and must outlive them.
	var scanCount, unattributed int
	if err := db.QueryRowContext(ctx,
		`SELECT COUNT(*), COUNT(*) FILTER (WHERE scanned_by IS NULL) FROM scans`,
	).Scan(&scanCount, &unattributed); err != nil {
		t.Fatal(err)
	}
	if scanCount != 3 || unattributed != 3 {
		t.Errorf("got %d scans (%d unattributed), want 3 scans all unattributed", scanCount, unattributed)
	}

	var notifCount, orphanedNotifs int
	if err := db.QueryRowContext(ctx,
		`SELECT COUNT(*), COUNT(*) FILTER (WHERE created_by IS NULL) FROM scheduled_notifications`,
	).Scan(&notifCount, &orphanedNotifs); err != nil {
		t.Fatal(err)
	}
	if notifCount != 1 || orphanedNotifs != 1 {
		t.Errorf("got %d notifications (%d unattributed), want 1 unattributed", notifCount, orphanedNotifs)
	}

	// Their two review assignments cascaded, and trg_update_vote_counts should
	// have walked the applications' counters back down.
	var reviewCount int
	if err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM application_reviews`).Scan(&reviewCount); err != nil {
		t.Fatal(err)
	}
	if reviewCount != 0 {
		t.Errorf("got %d review rows, want 0", reviewCount)
	}
	var maxAssigned int
	if err := db.QueryRowContext(ctx, `SELECT MAX(reviews_assigned) FROM applications`).Scan(&maxAssigned); err != nil {
		t.Fatal(err)
	}
	if maxAssigned != 0 {
		t.Errorf("reviews_assigned did not decrement: max is %d, want 0", maxAssigned)
	}

	// The toggle setting is a JSONB array keyed by user id with no foreign key,
	// so nothing but this method prunes it.
	var toggles []byte
	if err := db.QueryRowContext(ctx,
		`SELECT value FROM settings WHERE key = 'review_assignment_toggle'`,
	).Scan(&toggles); err != nil {
		t.Fatal(err)
	}
	entries, err := parseReviewAssignmentEntries(toggles)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 1 || entries[0].ID != "11111111-1111-1111-1111-111111111111" {
		t.Errorf("stale toggle entry left behind: %+v", entries)
	}

	if _, err := s.Delete(ctx, adminID); !errors.Is(err, ErrNotFound) {
		t.Errorf("second delete: got %v, want ErrNotFound", err)
	}
}

func TestIntegrationDeleteHacker(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	seedIntegration(t, db)
	seedIntegrationDeletion(t, db)

	s := &UsersStore{db: db}
	ctx := context.Background()
	const aliceID = "11111111-1111-1111-1111-111111111111"

	paths, err := s.Delete(ctx, aliceID)
	if err != nil {
		t.Fatalf("deleting the hacker failed: %v", err)
	}
	if len(paths.Resumes) != 1 || paths.Resumes[0] != "hackathons/test/resumes/"+aliceID+"/abc.pdf" {
		t.Errorf("resume path not collected for storage cleanup: %+v", paths.Resumes)
	}
	if len(paths.TravelReceipts) != 1 || paths.TravelReceipts[0] != "p/1.pdf" {
		t.Errorf("travel receipt paths not collected: %+v", paths.TravelReceipts)
	}

	var remaining int
	if err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM scans WHERE user_id = $1`, aliceID).Scan(&remaining); err != nil {
		t.Fatal(err)
	}
	if remaining != 0 {
		t.Errorf("got %d of the hacker's own scans left, want 0", remaining)
	}

	// insertCountedScan never counts down, so the cascade above would otherwise
	// leave scan_stats permanently overcounted.
	var stats []byte
	if err := db.QueryRowContext(ctx, `SELECT value FROM settings WHERE key = 'scan_stats'`).Scan(&stats); err != nil {
		t.Fatal(err)
	}
	var got map[string]int
	if err := json.Unmarshal(stats, &got); err != nil {
		t.Fatal(err)
	}
	want := map[string]int{"check_in": 1}
	if len(got) != len(want) || got["check_in"] != want["check_in"] {
		t.Errorf("scan_stats = %v, want %v", got, want)
	}
}

// TestIntegrationNotificationLease pins the delivery-lease contract that keeps a
// scheduled notification from being lost. ClaimDue used to set sent_at inside its
// own transaction, so any interruption before the pushes went out marked the
// notification delivered forever; these assertions are what stops that returning.
func TestIntegrationNotificationLease(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()

	ctx := context.Background()
	if _, err := db.ExecContext(ctx, `TRUNCATE scheduled_notifications CASCADE`); err != nil {
		t.Fatalf("truncate failed: %v", err)
	}

	s := &ScheduledNotificationsStore{db: db}
	lease := 2 * time.Minute
	const maxAttempts = 5

	due := ScheduledNotification{
		Title:       "Opening Ceremony",
		Body:        "Starting in 15 minutes",
		ScheduledAt: time.Now().Add(-time.Minute),
	}
	if err := s.Create(ctx, &due); err != nil {
		t.Fatalf("create failed: %v", err)
	}

	claimOnce := func(t *testing.T, at time.Time) *ScheduledNotification {
		t.Helper()
		rows, err := s.ClaimDue(ctx, at, lease, maxAttempts, 10)
		if err != nil {
			t.Fatalf("ClaimDue failed: %v", err)
		}
		if len(rows) == 0 {
			return nil
		}
		return &rows[0]
	}

	// A claim is a lease, not a delivery record.
	first := claimOnce(t, time.Now())
	if first == nil {
		t.Fatal("due notification was not claimed")
	}
	if first.SentAt != nil {
		t.Error("sent_at was set at claim time; delivery had not been attempted")
	}
	if first.ClaimedAt == nil {
		t.Error("claimed_at was not set")
	}
	if first.Attempts != 1 {
		t.Errorf("attempts = %d, want 1", first.Attempts)
	}

	// A live lease keeps a second dispatcher off the same row.
	if again := claimOnce(t, time.Now()); again != nil {
		t.Error("notification was claimed twice while its lease was live")
	}

	// Nor can an operator edit it mid-delivery. Before the lease a claimed row had
	// sent_at set and Update refused it; clearing the lease here instead would let
	// MarkSent stamp the edited content as sent once the original push landed.
	edited := *first
	edited.Title = "Opening Ceremony (edited mid-flight)"
	edited.ScheduledAt = time.Now().Add(time.Hour)
	if err := s.Update(ctx, &edited); !errors.Is(err, ErrNotificationInFlight) {
		t.Errorf("Update on a leased row: got %v, want ErrNotificationInFlight", err)
	} else if !errors.Is(err, ErrConflict) {
		t.Error("ErrNotificationInFlight must still read as a conflict for existing callers")
	}
	untouched, err := s.GetByID(ctx, first.ID)
	if err != nil {
		t.Fatalf("GetByID failed: %v", err)
	}
	if untouched.Title != first.Title || untouched.ClaimedAt == nil || untouched.Attempts != 1 {
		t.Errorf("refused Update still changed the row: title=%q claimed_at=%v attempts=%d",
			untouched.Title, untouched.ClaimedAt, untouched.Attempts)
	}

	// A claim the batch never reached is handed back with its attempt refunded, and
	// is claimable again straight away rather than after the lease lapses.
	if err := s.ReleaseUnattempted(ctx, []string{first.ID}); err != nil {
		t.Fatalf("ReleaseUnattempted failed: %v", err)
	}
	// Refunding a row that is not leased is a no-op, not a way to drive attempts negative.
	if err := s.ReleaseUnattempted(ctx, []string{first.ID}); err != nil {
		t.Fatalf("second ReleaseUnattempted failed: %v", err)
	}
	if err := s.ReleaseUnattempted(ctx, nil); err != nil {
		t.Fatalf("ReleaseUnattempted(nil) failed: %v", err)
	}
	refunded, err := s.GetByID(ctx, first.ID)
	if err != nil {
		t.Fatalf("GetByID failed: %v", err)
	}
	if refunded.ClaimedAt != nil || refunded.Attempts != 0 {
		t.Errorf("ReleaseUnattempted left claimed_at=%v attempts=%d, want NULL/0", refunded.ClaimedAt, refunded.Attempts)
	}
	reclaimed := claimOnce(t, time.Now())
	if reclaimed == nil {
		t.Fatal("unattempted notification was not claimable again")
	}
	if reclaimed.Attempts != 1 {
		t.Errorf("attempts = %d after reclaim, want 1", reclaimed.Attempts)
	}

	// The crash-recovery path: a process that dies mid-delivery leaves a lease that
	// expires, and the notification becomes claimable again instead of being lost.
	recovered := claimOnce(t, time.Now().Add(lease+time.Minute))
	if recovered == nil {
		t.Fatal("expired lease was never reclaimed; the notification would be lost")
	}
	if recovered.Attempts != 2 {
		t.Errorf("attempts = %d after reclaim, want 2", recovered.Attempts)
	}

	// A retryable failure hands the row straight back.
	if err := s.ReleaseClaim(ctx, recovered.ID, "list subscriptions: db down"); err != nil {
		t.Fatalf("ReleaseClaim failed: %v", err)
	}
	released, err := s.GetByID(ctx, recovered.ID)
	if err != nil {
		t.Fatalf("GetByID failed: %v", err)
	}
	if released.ClaimedAt != nil || released.SentAt != nil {
		t.Error("ReleaseClaim left the row leased or marked sent")
	}
	if released.LastError == nil {
		t.Error("ReleaseClaim did not record a cause")
	}
	if claimOnce(t, time.Now()) == nil {
		t.Error("released notification was not picked up again")
	}

	// Exhausting attempts takes the row out of the claim pool for good.
	if _, err := db.ExecContext(ctx,
		`UPDATE scheduled_notifications SET attempts = $1, claimed_at = NULL WHERE id = $2`,
		maxAttempts, recovered.ID); err != nil {
		t.Fatalf("attempt bump failed: %v", err)
	}
	if claimOnce(t, time.Now()) != nil {
		t.Error("notification was claimed past its attempt limit")
	}
	if err := s.MarkFailed(ctx, recovered.ID, "gave up"); err != nil {
		t.Fatalf("MarkFailed failed: %v", err)
	}
	failed, err := s.GetByID(ctx, recovered.ID)
	if err != nil {
		t.Fatalf("GetByID failed: %v", err)
	}
	if failed.FailedAt == nil || failed.SentAt != nil {
		t.Error("MarkFailed did not record a terminal, unsent failure")
	}

	// Editing clears the failure, which is the operator's retry path.
	failed.Title = "Opening Ceremony (moved)"
	failed.ScheduledAt = time.Now().Add(-time.Minute)
	if err := s.Update(ctx, failed); err != nil {
		t.Fatalf("Update failed: %v", err)
	}
	if failed.FailedAt != nil || failed.Attempts != 0 || failed.LastError != nil {
		t.Errorf("Update did not reset failure state: failed_at=%v attempts=%d last_error=%v",
			failed.FailedAt, failed.Attempts, failed.LastError)
	}
	requeued := claimOnce(t, time.Now())
	if requeued == nil {
		t.Fatal("edited notification was not re-queued")
	}

	// Only MarkSent means delivered — and it is final.
	if err := s.MarkSent(ctx, requeued.ID, 42); err != nil {
		t.Fatalf("MarkSent failed: %v", err)
	}
	sent, err := s.GetByID(ctx, requeued.ID)
	if err != nil {
		t.Fatalf("GetByID failed: %v", err)
	}
	if sent.SentAt == nil || sent.RecipientCount != 42 || sent.ClaimedAt != nil {
		t.Errorf("MarkSent state wrong: sent_at=%v recipients=%d claimed_at=%v",
			sent.SentAt, sent.RecipientCount, sent.ClaimedAt)
	}
	if claimOnce(t, time.Now().Add(time.Hour)) != nil {
		t.Error("a delivered notification was claimed again")
	}
}

// TestIntegrationGenerateFromSchedulePreservesLeaseState pins what regeneration is
// allowed to clear. Its DELETE used to rely on sent_at IS NULL alone, which was
// safe only while ClaimDue set sent_at at claim time: with the lease, a claimed
// row has sent_at NULL while its pushes are in flight and would have been deleted
// mid-delivery, and every failed row — the Failed tab's whole content for
// schedule-sourced reminders — would have been wiped by an unrelated action.
func TestIntegrationGenerateFromSchedulePreservesLeaseState(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	seedIntegration(t, db)
	ctx := context.Background()
	const adminID = "44444444-4444-4444-4444-444444444444"
	const eventID = "eeeeeeee-0000-0000-0000-000000000001"

	stmts := []string{
		`TRUNCATE scheduled_notifications, schedule CASCADE`,
		`INSERT INTO schedule (id, event_name, location, start_time, end_time) VALUES
		  ('` + eventID + `', 'Opening Ceremony', 'Main Hall', NOW() + interval '2 hour', NOW() + interval '3 hour')`,
		// One schedule-sourced row in each state, plus a manual one for contrast.
		`INSERT INTO scheduled_notifications (id, title, body, scheduled_at, schedule_id, created_by, sent_at, claimed_at, attempts, failed_at, last_error) VALUES
		  ('dddddddd-0000-0000-0000-00000000000a', 'failed',    'x', NOW() - interval '40 minute', '` + eventID + `', '` + adminID + `', NULL,  NULL,  5, NOW(), 'gave up'),
		  ('dddddddd-0000-0000-0000-00000000000b', 'in-flight', 'x', NOW() - interval '1 minute',  '` + eventID + `', '` + adminID + `', NULL,  NOW(), 1, NULL,  NULL),
		  ('dddddddd-0000-0000-0000-00000000000c', 'sent',      'x', NOW() - interval '2 hour',    '` + eventID + `', '` + adminID + `', NOW(), NULL,  1, NULL,  NULL),
		  ('dddddddd-0000-0000-0000-00000000000d', 'pending',   'x', NOW() + interval '30 minute', '` + eventID + `', '` + adminID + `', NULL,  NULL,  0, NULL,  NULL),
		  ('dddddddd-0000-0000-0000-00000000000e', 'manual',    'x', NOW() + interval '30 minute', NULL,             '` + adminID + `', NULL,  NULL,  0, NULL,  NULL)`,
	}
	for _, stmt := range stmts {
		if _, err := db.ExecContext(ctx, stmt); err != nil {
			t.Fatalf("seed failed: %v\n%s", err, stmt)
		}
	}

	s := &ScheduledNotificationsStore{db: db}
	result, err := s.GenerateFromSchedule(ctx, 15*time.Minute, nil, adminID, time.Now())
	if err != nil {
		t.Fatalf("GenerateFromSchedule failed: %v", err)
	}
	if result.Created != 1 || result.Skipped != 0 {
		t.Errorf("result = %+v, want 1 created / 0 skipped", result)
	}

	all, err := s.List(ctx)
	if err != nil {
		t.Fatalf("List failed: %v", err)
	}
	byTitle := map[string]ScheduledNotification{}
	for _, n := range all {
		byTitle[n.Title] = n
	}

	for _, title := range []string{"failed", "in-flight", "sent", "manual"} {
		if _, ok := byTitle[title]; !ok {
			t.Errorf("regeneration deleted the %q row", title)
		}
	}
	if n, ok := byTitle["in-flight"]; ok && n.ClaimedAt == nil {
		t.Error("regeneration cleared the in-flight row's lease")
	}
	if _, ok := byTitle["pending"]; ok {
		t.Error("regeneration left the stale pending reminder in place")
	}

	// The one replacement carries the new lead time: 2h out minus 15m.
	fresh, ok := byTitle["Opening Ceremony"]
	if !ok {
		t.Fatal("regeneration did not create the new reminder")
	}
	if fresh.ScheduleID == nil || *fresh.ScheduleID != eventID {
		t.Errorf("new reminder schedule_id = %v, want %s", fresh.ScheduleID, eventID)
	}
	if lead := time.Until(fresh.ScheduledAt); lead < 100*time.Minute || lead > 106*time.Minute {
		t.Errorf("new reminder fires in %s, want ~1h45m", lead.Round(time.Minute))
	}
	if len(all) != 5 {
		t.Errorf("got %d rows, want 5 (failed, in-flight, sent, manual, new reminder)", len(all))
	}
}

// TestIntegrationDelay pins that a bulk delay moves only pending rows.
func TestIntegrationDelay(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	seedIntegration(t, db)
	ctx := context.Background()
	const adminID = "44444444-4444-4444-4444-444444444444"
	const eventID = "eeeeeeee-0000-0000-0000-000000000001"

	stmts := []string{
		`TRUNCATE scheduled_notifications, schedule CASCADE`,
		`INSERT INTO schedule (id, event_name, location, start_time, end_time) VALUES
		  ('` + eventID + `', 'Opening Ceremony', 'Main Hall', NOW() + interval '2 hour', NOW() + interval '3 hour')`,
		`INSERT INTO scheduled_notifications (id, title, body, scheduled_at, schedule_id, created_by, sent_at, claimed_at, attempts, failed_at) VALUES
		  ('dddddddd-0000-0000-0000-00000000000a', 'failed',    'x', '2030-01-01T10:00:00Z', NULL,             '` + adminID + `', NULL,  NULL,  5, NOW()),
		  ('dddddddd-0000-0000-0000-00000000000b', 'in-flight', 'x', '2030-01-01T10:00:00Z', NULL,             '` + adminID + `', NULL,  NOW(), 1, NULL),
		  ('dddddddd-0000-0000-0000-00000000000c', 'sent',      'x', '2030-01-01T10:00:00Z', NULL,             '` + adminID + `', NOW(), NULL,  1, NULL),
		  ('dddddddd-0000-0000-0000-00000000000d', 'reminder',  'x', '2030-01-01T10:00:00Z', '` + eventID + `', '` + adminID + `', NULL,  NULL,  0, NULL),
		  ('dddddddd-0000-0000-0000-00000000000e', 'manual',    'x', '2030-01-01T10:00:00Z', NULL,             '` + adminID + `', NULL,  NULL,  0, NULL),
		  ('dddddddd-0000-0000-0000-00000000000f', 'unpicked',  'x', '2030-01-01T10:00:00Z', NULL,             '` + adminID + `', NULL,  NULL,  0, NULL)`,
	}
	for _, stmt := range stmts {
		if _, err := db.ExecContext(ctx, stmt); err != nil {
			t.Fatalf("seed failed: %v\n%s", err, stmt)
		}
	}

	s := &ScheduledNotificationsStore{db: db}
	delayed, err := s.Delay(ctx, []string{
		"dddddddd-0000-0000-0000-00000000000a",
		"dddddddd-0000-0000-0000-00000000000b",
		"dddddddd-0000-0000-0000-00000000000c",
		"dddddddd-0000-0000-0000-00000000000d",
		"dddddddd-0000-0000-0000-00000000000e",
	}, 25*time.Minute)
	if err != nil {
		t.Fatalf("Delay failed: %v", err)
	}
	if delayed != 2 {
		t.Errorf("delayed = %d, want 2 (reminder, manual)", delayed)
	}

	all, err := s.List(ctx)
	if err != nil {
		t.Fatalf("List failed: %v", err)
	}
	base := time.Date(2030, 1, 1, 10, 0, 0, 0, time.UTC)
	for _, n := range all {
		want := base
		if n.Title == "reminder" || n.Title == "manual" {
			want = base.Add(25 * time.Minute)
		}
		if !n.ScheduledAt.Equal(want) {
			t.Errorf("%s scheduled_at = %s, want %s", n.Title, n.ScheduledAt.UTC(), want)
		}
	}
}

// The EXISTS subquery joining walk_ins is only exercised here -- the handler
// suite runs on MockStore, so a typo in it would ship unnoticed.
func TestIntegrationGetCheckInEligibility(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	seedIntegration(t, db)
	s := &ApplicationsStore{db: db}
	ctx := context.Background()

	cases := []struct {
		name   string
		userID string
		want   CheckInEligibility
	}{
		{
			"accepted and confirmed",
			"11111111-1111-1111-1111-111111111111",
			CheckInEligibility{Status: StatusAccepted, RSVPStatus: RSVPConfirmed, PromotedWalkIn: false},
		},
		{
			"submitted and pending",
			"22222222-2222-2222-2222-222222222222",
			CheckInEligibility{Status: StatusSubmitted, RSVPStatus: RSVPPending, PromotedWalkIn: false},
		},
		{
			"promoted walk-in keeps a pending rsvp",
			"33333333-3333-3333-3333-333333333333",
			CheckInEligibility{Status: StatusDraft, RSVPStatus: RSVPPending, PromotedWalkIn: true},
		},
	}

	for _, tc := range cases {
		got, err := s.GetCheckInEligibility(ctx, tc.userID)
		if err != nil {
			t.Fatalf("%s: %v", tc.name, err)
		}
		if *got != tc.want {
			t.Errorf("%s: got %+v, want %+v", tc.name, *got, tc.want)
		}
	}

	_, err := s.GetCheckInEligibility(ctx, "99999999-9999-9999-9999-999999999999")
	if !errors.Is(err, ErrNotFound) {
		t.Errorf("unknown user: got %v, want ErrNotFound", err)
	}
}

// seedCheckIns layers attendance on top of seedIntegration. Bob becomes a
// second accepted, RSVP-confirmed hacker so there is someone to be a no-show.
// Alice checks in through "door", a renamed check-in type, to prove the
// check-in set comes from the scan_types setting rather than a hardcoded name;
// Carol is the promoted walk-in who checks in without an RSVP; Bob only has a
// meal scan, which must not count as attendance.
func seedCheckIns(t *testing.T, db *sql.DB) {
	t.Helper()
	ctx := context.Background()
	stmts := []string{
		`INSERT INTO settings (key, value) VALUES ('scan_types', '[
		    {"name":"door","display_name":"Door","category":"check_in","is_active":true},
		    {"name":"check_in","display_name":"Check In","category":"check_in","is_active":false},
		    {"name":"lunch","display_name":"Lunch","category":"meal","is_active":true}
		  ]'::jsonb)
		 ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
		`UPDATE applications SET status = 'accepted', rsvp_status = 'confirmed'
		 WHERE id = 'aaaaaaaa-0000-0000-0000-000000000002'`,
		`INSERT INTO scans (user_id, scan_type, scanned_by, scanned_at) VALUES
		  ('11111111-1111-1111-1111-111111111111','door',NULL,'2026-01-01T10:00:00Z'),
		  ('11111111-1111-1111-1111-111111111111','check_in',NULL,'2026-01-01T11:00:00Z'),
		  ('33333333-3333-3333-3333-333333333333','check_in',NULL,'2026-01-01T12:00:00Z'),
		  ('22222222-2222-2222-2222-222222222222','lunch',NULL,'2026-01-01T13:00:00Z')`,
	}
	for _, s := range stmts {
		if _, err := db.ExecContext(ctx, s); err != nil {
			t.Fatalf("check-in seed failed: %v\n%s", err, s)
		}
	}
}

func TestIntegrationEventTimeline(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	seedIntegration(t, db)
	seedCheckIns(t, db)
	s := &ApplicationsStore{db: db}

	// Chicago is UTC-6 in January. The renamed and the inactive check-in
	// types both count as check-ins; lunch is the only other scan.
	want := []EventTimelinePoint{
		{Hour: "2026-01-01T04", CheckIns: 1, OtherScans: 0},
		{Hour: "2026-01-01T05", CheckIns: 1, OtherScans: 0},
		{Hour: "2026-01-01T06", CheckIns: 1, OtherScans: 0},
		{Hour: "2026-01-01T07", CheckIns: 0, OtherScans: 1},
	}
	got, err := s.GetEventTimeline(context.Background(), "America/Chicago")
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("got %+v, want %+v", got, want)
	}

	if _, err := s.GetEventTimeline(context.Background(), "Mars/Olympus"); !errors.Is(err, ErrInvalidTimezone) {
		t.Errorf("unknown zone: err = %v, want ErrInvalidTimezone", err)
	}
}

func TestIntegrationAttendance(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	seedIntegration(t, db)
	seedCheckIns(t, db)
	s := &ApplicationsStore{db: db}
	ctx := context.Background()

	yes, no := true, false
	for _, tc := range []struct {
		name    string
		filters ApplicationListFilters
		want    int
	}{
		{"checked in", ApplicationListFilters{CheckedIn: &yes}, 2},
		{"not checked in", ApplicationListFilters{CheckedIn: &no}, 1},
	} {
		res, err := s.List(ctx, tc.filters, nil, DirectionForward, 50)
		if err != nil {
			t.Fatalf("%s: %v", tc.name, err)
		}
		if len(res.Applications) != tc.want {
			t.Errorf("%s: got %d rows, want %d", tc.name, len(res.Applications), tc.want)
		}
	}

	res, err := s.List(ctx, ApplicationListFilters{}, nil, DirectionForward, 50)
	if err != nil {
		t.Fatal(err)
	}
	firstDoor := time.Date(2026, 1, 1, 10, 0, 0, 0, time.UTC)
	for _, item := range res.Applications {
		switch *item.FirstName {
		case "Alice":
			// The earliest of her two check-in scans, across both check-in types.
			if item.CheckedInAt == nil || !item.CheckedInAt.Equal(firstDoor) {
				t.Errorf("Alice checked_in_at = %v, want %v", item.CheckedInAt, firstDoor)
			}
		case "Bob":
			if item.CheckedInAt != nil {
				t.Errorf("Bob checked_in_at = %v, want nil (meal scans are not check-ins)", *item.CheckedInAt)
			}
		case "Carol":
			if item.CheckedInAt == nil {
				t.Error("Carol checked_in_at = nil, want her walk-in check-in")
			}
		}
	}

	stats, err := s.GetStats(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if stats.RSVPConfirmed != 2 || stats.RSVPPending != 0 || stats.RSVPDeclined != 0 {
		t.Errorf("rsvp = %d confirmed / %d pending / %d declined, want 2/0/0",
			stats.RSVPConfirmed, stats.RSVPPending, stats.RSVPDeclined)
	}
	if stats.CheckedIn != 2 || stats.NoShows != 1 {
		t.Errorf("attendance = %d checked in / %d no-shows, want 2/1", stats.CheckedIn, stats.NoShows)
	}

	ops, err := s.GetFormOperationsStats(ctx)
	if err != nil {
		t.Fatal(err)
	}
	a := ops.Attendance
	if a.CheckedIn != 2 || a.CheckedInConfirmed != 1 || a.CheckedInWithoutRSVP != 1 || a.NoShows != 1 {
		t.Errorf("attendance = %+v, want 2 checked in, 1 confirmed, 1 without RSVP, 1 no-show", a)
	}
	if a.ShowRate != 50 {
		t.Errorf("show rate = %v, want 50", a.ShowRate)
	}
	carolIn := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	if a.LatestCheckIn == nil || !a.LatestCheckIn.Equal(carolIn) {
		t.Errorf("latest check-in = %v, want %v", a.LatestCheckIn, carolIn)
	}
}

func TestIntegrationUserTheme(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	seedIntegration(t, db)

	s := &UsersStore{db: db}
	ctx := context.Background()
	const aliceID = "11111111-1111-1111-1111-111111111111"

	// Every user starts in dark mode, including ones created through Create,
	// except sponsors, whose portal defaults to light.
	alice, err := s.GetByID(ctx, aliceID)
	if err != nil {
		t.Fatal(err)
	}
	if alice.Theme != ThemeDark {
		t.Errorf("seeded user theme = %q, want %q", alice.Theme, ThemeDark)
	}
	created := &User{SuperTokensUserID: "st-theme", Email: "theme@example.com", Role: RoleHacker, AuthMethod: AuthMethodPasswordless}
	if err := s.Create(ctx, created); err != nil {
		t.Fatal(err)
	}
	if created.Theme != ThemeDark {
		t.Errorf("created user theme = %q, want %q", created.Theme, ThemeDark)
	}
	sponsor := &User{SuperTokensUserID: "st-theme-sponsor", Email: "recruiter@sponsor.example", Role: RoleSponsor, AuthMethod: AuthMethodPasswordless}
	if err := s.Create(ctx, sponsor); err != nil {
		t.Fatal(err)
	}
	if sponsor.Theme != ThemeLight {
		t.Errorf("created sponsor theme = %q, want %q", sponsor.Theme, ThemeLight)
	}

	if err := s.UpdateTheme(ctx, aliceID, ThemeLight); err != nil {
		t.Fatal(err)
	}
	alice, err = s.GetBySuperTokensID(ctx, "st-1")
	if err != nil {
		t.Fatal(err)
	}
	if alice.Theme != ThemeLight {
		t.Errorf("theme after update = %q, want %q", alice.Theme, ThemeLight)
	}

	if err := s.UpdateTheme(ctx, "99999999-9999-9999-9999-999999999999", ThemeLight); !errors.Is(err, ErrNotFound) {
		t.Errorf("unknown user: got %v, want ErrNotFound", err)
	}

	if err := s.UpdateTheme(ctx, aliceID, Theme("blue")); err == nil {
		t.Error("an unknown theme should violate users_theme_check")
	}
}

func TestIntegrationWithdrawAndForfeitRSVP(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	seedIntegration(t, db)
	seedCheckIns(t, db) // Alice checked in; Bob accepted and confirmed but not checked in
	s := &ApplicationsStore{db: db}
	ctx := context.Background()
	const (
		alice = "aaaaaaaa-0000-0000-0000-000000000001"
		bob   = "aaaaaaaa-0000-0000-0000-000000000002"
		carol = "aaaaaaaa-0000-0000-0000-000000000003"
	)

	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := db.ExecContext(ctx, query, args...); err != nil {
			t.Fatalf("%v\n%s", err, query)
		}
	}
	rsvpOf := func(id string) RSVPStatus {
		t.Helper()
		var status RSVPStatus
		if err := db.QueryRowContext(ctx, `SELECT rsvp_status FROM applications WHERE id = $1`, id).Scan(&status); err != nil {
			t.Fatal(err)
		}
		return status
	}

	exec(`UPDATE applications SET rsvp_responses = '{"shirt":"M"}' WHERE id = $1`, bob)

	withdrawn := &Application{ID: bob}
	if err := s.WithdrawRSVP(ctx, withdrawn); err != nil {
		t.Fatalf("withdraw confirmed: %v", err)
	}
	if withdrawn.RSVPStatus != RSVPWithdrawn {
		t.Errorf("withdraw returned %q, want withdrawn", withdrawn.RSVPStatus)
	}
	var kept bool
	if err := db.QueryRowContext(ctx,
		`SELECT rsvp_responses = '{"shirt":"M"}'::jsonb FROM applications WHERE id = $1`, bob,
	).Scan(&kept); err != nil || !kept {
		t.Errorf("withdraw dropped the rsvp answers (err %v)", err)
	}
	if err := s.WithdrawRSVP(ctx, &Application{ID: bob}); !errors.Is(err, ErrConflict) {
		t.Errorf("withdraw twice: got %v, want ErrConflict", err)
	}
	if err := s.WithdrawRSVP(ctx, &Application{ID: alice}); !errors.Is(err, ErrConflict) {
		t.Errorf("withdraw after check-in: got %v, want ErrConflict", err)
	}
	if got := rsvpOf(alice); got != RSVPConfirmed {
		t.Errorf("checked-in alice is %q, want confirmed", got)
	}

	// Bob is released and pending; Carol is accepted but not yet released;
	// Alice already confirmed. Only Bob may be forfeited.
	exec(`UPDATE applications SET rsvp_status = 'pending', released_status = 'accepted' WHERE id = $1`, bob)
	exec(`UPDATE applications SET status = 'accepted', released_status = NULL WHERE id = $1`, carol)

	n, err := s.ForfeitPendingRSVPs(ctx, []string{alice, bob, carol})
	if err != nil {
		t.Fatalf("forfeit: %v", err)
	}
	if n != 1 {
		t.Errorf("forfeited %d, want 1", n)
	}
	for id, want := range map[string]RSVPStatus{alice: RSVPConfirmed, bob: RSVPForfeited, carol: RSVPPending} {
		if got := rsvpOf(id); got != want {
			t.Errorf("%s is %q, want %q", id, got, want)
		}
	}
}

func TestIntegrationAdmit(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	seedIntegration(t, db)
	ctx := context.Background()
	const (
		bob     = "22222222-2222-2222-2222-222222222222" // submitted, pending RSVP
		dave    = "55555555-5555-5555-5555-555555555555" // signed in, never applied
		adminID = "44444444-4444-4444-4444-444444444444"
	)
	if _, err := db.ExecContext(ctx, `
		INSERT INTO users (id, supertokens_user_id, email, role)
		VALUES ($1, 'st-5', 'dave@example.com', 'hacker')`, dave); err != nil {
		t.Fatal(err)
	}
	walkIns := &WalkInsStore{db: db}
	if _, _, err := walkIns.Enqueue(ctx, bob); err != nil {
		t.Fatal(err)
	}

	s := &ApplicationsStore{db: db}
	hardware := &HardwareStore{db: db}
	for _, id := range []string{bob, dave} {
		if err := s.Admit(ctx, id, adminID); err != nil {
			t.Fatalf("admit %s: %v", id, err)
		}
		// Twice, as a retry after a failed check-in scan would.
		if err := s.Admit(ctx, id, adminID); err != nil {
			t.Fatalf("admit %s again: %v", id, err)
		}

		e, err := s.GetCheckInEligibility(ctx, id)
		if err != nil {
			t.Fatal(err)
		}
		if e.Status != StatusAccepted || e.RSVPStatus != RSVPConfirmed {
			t.Errorf("%s is %s/%s, want accepted/confirmed", id, e.Status, e.RSVPStatus)
		}
		var released ApplicationStatus
		if err := db.QueryRowContext(ctx,
			`SELECT released_status FROM applications WHERE user_id = $1`, id,
		).Scan(&released); err != nil || released != StatusAccepted {
			t.Errorf("%s released as %q (err %v), want accepted", id, released, err)
		}
		// The RSVP rule that gates the directory, teams, hardware, prints and codes.
		if h, err := hardware.Eligibility(ctx, id); err != nil || !h.Member {
			t.Errorf("%s fails the RSVP rule: %+v (err %v)", id, h, err)
		}
	}

	if state, err := walkIns.State(ctx, bob); err != nil || state != WalkInPromoted {
		t.Errorf("bob's walk-in state = %v (err %v), want promoted out of the queue", state, err)
	}
}

// TestIntegrationScanStatsCountedWithScan pins insertCountedScan: one statement
// records a scan and counts it, a repeat is refused and counts nothing, and
// repeatable purchases count every time.
func TestIntegrationScanStatsCountedWithScan(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	seedIntegration(t, db)
	ctx := context.Background()
	if _, err := db.ExecContext(ctx, `UPDATE settings SET value = '{}' WHERE key = 'scan_stats'`); err != nil {
		t.Fatal(err)
	}

	s := &ScansStore{db: db}
	const alice, bob = "11111111-1111-1111-1111-111111111111", "22222222-2222-2222-2222-222222222222"
	admin := "44444444-4444-4444-4444-444444444444"
	for _, userID := range []string{alice, bob} {
		if err := s.Create(ctx, &Scan{UserID: userID, ScanType: "lunch", ScannedBy: &admin, Points: 5}); err != nil {
			t.Fatalf("lunch scan for %s: %v", userID, err)
		}
	}
	if err := s.Create(ctx, &Scan{UserID: alice, ScanType: "lunch", ScannedBy: &admin}); !errors.Is(err, ErrConflict) {
		t.Fatalf("repeat lunch scan: err = %v, want ErrConflict", err)
	}
	// Alice's lunch left her 5 points, enough for two 1-point stickers.
	for range 2 {
		if _, err := s.CreatePurchase(ctx, &Scan{UserID: alice, ScanType: "sticker", ScannedBy: &admin, Points: -1}); err != nil {
			t.Fatalf("sticker purchase: %v", err)
		}
	}

	var raw []byte
	if err := db.QueryRowContext(ctx, `SELECT value FROM settings WHERE key = 'scan_stats'`).Scan(&raw); err != nil {
		t.Fatal(err)
	}
	var got map[string]int
	if err := json.Unmarshal(raw, &got); err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 || got["lunch"] != 2 || got["sticker"] != 2 {
		t.Errorf("scan_stats = %v, want lunch 2 and sticker 2", got)
	}
}
