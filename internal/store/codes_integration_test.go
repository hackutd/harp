package store

import (
	"context"
	"encoding/json"
	"errors"
	"sync"
	"testing"
)

func seedCodesIntegration(t *testing.T) (*CodesStore, string, string) {
	db := integrationDB(t)
	t.Cleanup(func() { db.Close() })
	seedIntegration(t, db)
	ctx := context.Background()
	if _, err := db.ExecContext(ctx, `DELETE FROM sponsors`); err != nil {
		t.Fatal(err)
	}
	var lovable, nvidia string
	if err := db.QueryRowContext(ctx, `INSERT INTO sponsors (name) VALUES ('Lovable') RETURNING id`).Scan(&lovable); err != nil {
		t.Fatal(err)
	}
	if err := db.QueryRowContext(ctx, `INSERT INTO sponsors (name) VALUES ('NVIDIA') RETURNING id`).Scan(&nvidia); err != nil {
		t.Fatal(err)
	}
	s := &CodesStore{db: db}
	for _, p := range []*CodePool{
		{SponsorID: lovable, Title: "Lovable Pro"},
		{SponsorID: nvidia, PerTeam: true, NeedsApproval: true},
	} {
		if err := s.CreatePool(ctx, p); err != nil {
			t.Fatal(err)
		}
	}
	return s, lovable, nvidia
}

func TestIntegrationCodesInstantClaim(t *testing.T) {
	s, lovable, _ := seedCodesIntegration(t)
	ctx := context.Background()

	if err := s.CreatePool(ctx, &CodePool{SponsorID: lovable}); !errors.Is(err, ErrConflict) {
		t.Fatalf("a second pool: err = %v, want ErrConflict", err)
	}
	// Before any code is out, a pool can still change who it gives codes to.
	for _, perTeam := range []bool{true, false} {
		if err := s.UpdatePool(ctx, &CodePool{SponsorID: lovable, PerTeam: perTeam}); err != nil {
			t.Fatalf("switching an unused pool to per_team=%v: %v", perTeam, err)
		}
	}
	if added, err := s.ImportCodes(ctx, lovable, []string{"A", "B", "C"}); err != nil || added != 3 {
		t.Fatalf("import = %d, %v", added, err)
	}
	if added, err := s.ImportCodes(ctx, lovable, []string{"C", "D"}); err != nil || added != 1 {
		t.Fatalf("re-import = %d, %v; want only D added", added, err)
	}

	alice := hwAlice
	code, err := s.Claim(ctx, lovable, CodeOwner{UserID: &alice})
	if err != nil {
		t.Fatal(err)
	}
	if again, err := s.Claim(ctx, lovable, CodeOwner{UserID: &alice}); err != nil || again != code {
		t.Fatalf("claiming again = %q, %v; want %q", again, err, code)
	}
	if held, err := s.HeldCodes(ctx, hwAlice, nil); err != nil || held[lovable] != code {
		t.Fatalf("HeldCodes = %v, %v", held, err)
	}

	// Three hackers race for the last three codes; each gets a different one.
	others := []string{hwBob, hwCarol, hwAdmin}
	got := make([]string, len(others))
	errs := make([]error, len(others))
	var wg sync.WaitGroup
	for i := range others {
		wg.Add(1)
		go func() {
			defer wg.Done()
			got[i], errs[i] = s.Claim(ctx, lovable, CodeOwner{UserID: &others[i]})
		}()
	}
	wg.Wait()
	seen := map[string]bool{code: true}
	for i, err := range errs {
		if err != nil || seen[got[i]] {
			t.Fatalf("racing claims = %v, %v", got, errs)
		}
		seen[got[i]] = true
	}

	stranger := "66666666-6666-6666-6666-666666666666"
	pool, err := s.GetPool(ctx, lovable)
	if err != nil || pool.Total != 4 || pool.Claimed != 4 || pool.SponsorName != "Lovable" {
		t.Fatalf("pool = %+v, %v", pool, err)
	}
	if _, err := s.Claim(ctx, lovable, CodeOwner{UserID: &stranger}); !errors.Is(err, ErrCodesExhausted) {
		t.Fatalf("claiming from an empty pool: err = %v, want ErrCodesExhausted", err)
	}
	// Going per team now would hide every hacker's code and hand out more.
	if err := s.UpdatePool(ctx, &CodePool{SponsorID: lovable, PerTeam: true}); !errors.Is(err, ErrCodePoolOwnerFixed) {
		t.Fatalf("switching a used pool to per team: err = %v, want ErrCodePoolOwnerFixed", err)
	}
	if err := s.UpdatePool(ctx, &CodePool{SponsorID: lovable, Title: "Lovable Pro"}); err != nil {
		t.Fatalf("editing a used pool's card: %v", err)
	}
	if err := s.UpdatePool(ctx, &CodePool{SponsorID: stranger}); !errors.Is(err, ErrNotFound) {
		t.Fatalf("updating a missing pool: err = %v, want ErrNotFound", err)
	}
	if err := s.DeletePool(ctx, lovable); !errors.Is(err, ErrCodePoolInUse) {
		t.Fatalf("deleting a used pool: err = %v, want ErrCodePoolInUse", err)
	}
}

func TestIntegrationCodesTeamRequests(t *testing.T) {
	s, _, nvidia := seedCodesIntegration(t)
	ctx := context.Background()

	if _, err := s.ImportCodes(ctx, nvidia, []string{"NV-1", "NV-2"}); err != nil {
		t.Fatal(err)
	}
	duo := seedTeam(t, s.db, "Duo", hwAlice, hwCarol)

	req, err := s.CreateRequest(ctx, nvidia, hwAlice, &duo, []string{hwAlice, hwCarol}, json.RawMessage(`{"idea":"gpu"}`))
	if err != nil {
		t.Fatal(err)
	}
	if len(req.Members) != 2 || req.TeamName == nil || *req.TeamName != "Duo" || len(req.RepeatEmails) != 0 {
		t.Fatalf("request = %+v", req)
	}
	// A teammate can't stack a second request on the team's.
	if _, err := s.CreateRequest(ctx, nvidia, hwCarol, &duo, []string{hwCarol, hwAlice}, json.RawMessage(`{}`)); !errors.Is(err, ErrCodeRequestPending) {
		t.Fatalf("second pending request: err = %v, want ErrCodeRequestPending", err)
	}
	if latest, err := s.LatestRequests(ctx, hwCarol, &duo); err != nil || latest[nvidia].ID != req.ID {
		t.Fatalf("Carol's latest = %v, %v", latest, err)
	}

	approved, err := s.ApproveRequest(ctx, req.ID, hwAdmin, "enjoy")
	if err != nil {
		t.Fatal(err)
	}
	if approved.Status != CodeRequestApproved || approved.Code == nil || approved.DecidedByEmail == nil {
		t.Fatalf("approved = %+v", approved)
	}
	if _, err := s.ApproveRequest(ctx, req.ID, hwAdmin, ""); !errors.Is(err, ErrCodeRequestState) {
		t.Fatalf("approving twice: err = %v, want ErrCodeRequestState", err)
	}
	// The code is the team's: Carol sees it too.
	if held, err := s.HeldCodes(ctx, hwCarol, &duo); err != nil || held[nvidia] != *approved.Code {
		t.Fatalf("Carol's held codes = %v, %v", held, err)
	}
	if _, err := s.CreateRequest(ctx, nvidia, hwCarol, &duo, []string{hwCarol}, json.RawMessage(`{}`)); !errors.Is(err, ErrCodeAlreadyHeld) {
		t.Fatalf("requesting with a code in hand: err = %v, want ErrCodeAlreadyHeld", err)
	}

	// Carol asks again on a new team with Bob: allowed, but flagged.
	if _, err := s.db.ExecContext(ctx, `DELETE FROM team_members WHERE user_id = $1`, hwCarol); err != nil {
		t.Fatal(err)
	}
	pair := seedTeam(t, s.db, "Pair", hwBob, hwCarol)
	again, err := s.CreateRequest(ctx, nvidia, hwBob, &pair, []string{hwBob, hwCarol}, json.RawMessage(`{}`))
	if err != nil {
		t.Fatal(err)
	}
	if len(again.RepeatEmails) != 1 || again.RepeatEmails[0] != "carol@example.com" {
		t.Fatalf("repeat emails = %v, want Carol", again.RepeatEmails)
	}
	if list, err := s.ListRequests(ctx, "pending", "pair"); err != nil || len(list) != 1 || list[0].ID != again.ID {
		t.Fatalf("ListRequests = %+v, %v", list, err)
	}
	rejected, err := s.RejectRequest(ctx, again.ID, hwAdmin, "one per person")
	if err != nil || rejected.Status != CodeRequestRejected || rejected.Note != "one per person" {
		t.Fatalf("rejected = %+v, %v", rejected, err)
	}
	if counts, err := s.CountRequests(ctx); err != nil || counts != (CodeRequestCounts{Approved: 1, Rejected: 1}) {
		t.Fatalf("counts = %+v, %v", counts, err)
	}
}
