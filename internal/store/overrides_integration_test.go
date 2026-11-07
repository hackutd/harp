package store

import (
	"context"
	"errors"
	"testing"
)

// The super admin overrides on the grade page: RSVP status, a one-off
// decision release, and undoing a check-in.
func TestIntegrationSuperAdminOverrides(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	seedIntegration(t, db)
	ctx := context.Background()
	apps := &ApplicationsStore{db: db}
	scans := &ScansStore{db: db}

	const bob = "aaaaaaaa-0000-0000-0000-000000000002"   // submitted, RSVP pending
	const carol = "aaaaaaaa-0000-0000-0000-000000000003" // draft
	const alice = "aaaaaaaa-0000-0000-0000-000000000001" // accepted, travel approved

	t.Run("SetRSVPStatus stamps a claimed spot", func(t *testing.T) {
		got, err := apps.SetRSVPStatus(ctx, bob, RSVPConfirmed)
		if err != nil {
			t.Fatal(err)
		}
		if got.RSVPStatus != RSVPConfirmed || got.RSVPSubmittedAt == nil {
			t.Fatalf("got %s at %v, want confirmed with a time", got.RSVPStatus, got.RSVPSubmittedAt)
		}
		if _, err := apps.SetRSVPStatus(ctx, "aaaaaaaa-0000-0000-0000-00000000ffff", RSVPDeclined); !errors.Is(err, ErrNotFound) {
			t.Fatalf("missing application: got %v, want ErrNotFound", err)
		}
	})

	t.Run("ReleaseDecision publishes status and travel", func(t *testing.T) {
		got, err := apps.ReleaseDecision(ctx, alice)
		if err != nil {
			t.Fatal(err)
		}
		if got.ReleasedStatus == nil || *got.ReleasedStatus != StatusAccepted {
			t.Fatalf("released status = %v, want accepted", got.ReleasedStatus)
		}
		if got.ReleasedTravelStatus == nil || *got.ReleasedTravelStatus != TravelApproved ||
			got.ReleasedTravelAmountCents == nil || *got.ReleasedTravelAmountCents != 20000 {
			t.Fatalf("released travel = %v %v, want approved 20000", got.ReleasedTravelStatus, got.ReleasedTravelAmountCents)
		}
		if _, err := apps.ReleaseDecision(ctx, carol); !errors.Is(err, ErrConflict) {
			t.Fatalf("draft: got %v, want ErrConflict", err)
		}
		if _, err := apps.ReleaseDecision(ctx, "aaaaaaaa-0000-0000-0000-00000000ffff"); !errors.Is(err, ErrNotFound) {
			t.Fatalf("missing application: got %v, want ErrNotFound", err)
		}
	})

	t.Run("DeleteCheckIns removes only check-in scans", func(t *testing.T) {
		const user = "11111111-1111-1111-1111-111111111111"
		if _, err := db.ExecContext(ctx, `DELETE FROM scans`); err != nil {
			t.Fatal(err)
		}
		for _, scanType := range []string{"check_in", "lunch"} {
			if err := scans.Create(ctx, &Scan{UserID: user, ScanType: scanType}); err != nil {
				t.Fatal(err)
			}
		}

		removed, err := scans.DeleteCheckIns(ctx, user, []string{"check_in"})
		if err != nil || removed != 1 {
			t.Fatalf("removed %d, err %v; want 1, nil", removed, err)
		}
		left, err := scans.GetByUserID(ctx, user)
		if err != nil || len(left) != 1 || left[0].ScanType != "lunch" {
			t.Fatalf("left %+v, err %v; want only lunch", left, err)
		}
		if removed, err := scans.DeleteCheckIns(ctx, user, []string{"check_in"}); err != nil || removed != 0 {
			t.Fatalf("second undo removed %d, err %v; want 0, nil", removed, err)
		}
	})
}
