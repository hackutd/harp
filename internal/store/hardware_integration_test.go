package store

import (
	"context"
	"encoding/json"
	"errors"
	"sync"
	"testing"
)

const (
	hwAlice = "11111111-1111-1111-1111-111111111111"
	hwBob   = "22222222-2222-2222-2222-222222222222"
	hwCarol = "33333333-3333-3333-3333-333333333333"
	hwAdmin = "44444444-4444-4444-4444-444444444444"
)

// seedHardwareIntegration builds on seedIntegration: Alice has a confirmed
// RSVP and is checked in, Carol is a promoted walk-in who isn't, and Bob
// hasn't RSVPed.
func seedHardwareIntegration(t *testing.T) *HardwareStore {
	db := integrationDB(t)
	t.Cleanup(func() { db.Close() })
	seedIntegration(t, db)
	for _, s := range []string{
		`TRUNCATE hardware_items, hardware_requests CASCADE`,
		`UPDATE applications SET released_status = 'accepted' WHERE user_id = '` + hwAlice + `'`,
		`INSERT INTO scans (user_id, scan_type, scanned_by) VALUES ('` + hwAlice + `', 'check_in', '` + hwAdmin + `')`,
	} {
		if _, err := db.ExecContext(context.Background(), s); err != nil {
			t.Fatalf("seed failed: %v\n%s", err, s)
		}
	}
	return &HardwareStore{db: db}
}

func itemByName(t *testing.T, s *HardwareStore, name string) HardwareItem {
	t.Helper()
	items, err := s.ListItems(context.Background(), true)
	if err != nil {
		t.Fatal(err)
	}
	for _, i := range items {
		if i.Name == name {
			return i
		}
	}
	t.Fatalf("no item %q", name)
	return HardwareItem{}
}

func TestIntegrationHardwareEligibility(t *testing.T) {
	s := seedHardwareIntegration(t)
	ctx := context.Background()

	for id, want := range map[string]HardwareEligibility{
		hwAlice: {Member: true, CheckedIn: true},
		hwBob:   {},
		hwCarol: {Member: true},
	} {
		got, err := s.Eligibility(ctx, id)
		if err != nil {
			t.Fatal(err)
		}
		if got != want {
			t.Errorf("Eligibility(%s) = %+v, want %+v", id, got, want)
		}
	}

	team, err := s.ResolveTeam(ctx, []string{"CAROL@example.com", "nobody@example.com"})
	if err != nil {
		t.Fatal(err)
	}
	if len(team) != 1 || team[0].UserID != hwCarol || !team[0].Member {
		t.Fatalf("ResolveTeam = %+v, want only Carol, a member", team)
	}
}

func TestIntegrationHardwareLifecycle(t *testing.T) {
	s := seedHardwareIntegration(t)
	ctx := context.Background()

	pi := &HardwareItem{Name: "Raspberry Pi 5", Category: "Single-board computers", Quantity: 3}
	wires := &HardwareItem{Name: "Jumper wires", Category: "Prototyping", Quantity: 10, Consumable: true}
	hidden := &HardwareItem{Name: "Prototype", Quantity: 1, Hidden: true}
	for _, i := range []*HardwareItem{pi, wires, hidden} {
		if err := s.CreateItem(ctx, i); err != nil {
			t.Fatal(err)
		}
	}

	if _, err := s.CreateRequest(ctx, hwAlice, []string{hwAlice}, []HardwareLineQuantity{{hidden.ID, 1}}, json.RawMessage(`{}`)); !errors.Is(err, ErrHardwareUnknownItem) {
		t.Fatalf("requesting a hidden item: err = %v, want ErrHardwareUnknownItem", err)
	}

	req, err := s.CreateRequest(ctx, hwAlice, []string{hwAlice, hwCarol},
		[]HardwareLineQuantity{{pi.ID, 2}, {wires.ID, 4}}, json.RawMessage(`{"project_idea":"robot"}`))
	if err != nil {
		t.Fatal(err)
	}
	if len(req.Members) != 2 || req.Members[0].UserID != hwAlice || !req.Members[0].CheckedIn {
		t.Fatalf("members = %+v, want Alice (checked in) first, then Carol", req.Members)
	}
	if mine, err := s.ListForUser(ctx, hwCarol); err != nil || len(mine) != 1 {
		t.Fatalf("Carol's requests = %v, %v; want the team's one", mine, err)
	}

	// A pending request holds nothing.
	if got := itemByName(t, s, "Raspberry Pi 5").Available(); got != 3 {
		t.Fatalf("pending: %d Pis available, want 3", got)
	}

	if _, err := s.Approve(ctx, req.ID, hwAdmin, []HardwareLineQuantity{{pi.ID, 4}}, ""); err == nil {
		t.Fatal("approving 4 of 3 Pis succeeded")
	}
	if _, err := s.Approve(ctx, req.ID, hwAdmin, []HardwareLineQuantity{{hidden.ID, 1}}, ""); !errors.Is(err, ErrHardwareNotRequested) {
		t.Fatalf("approving an unrequested item: err = %v, want ErrHardwareNotRequested", err)
	}
	approved, err := s.Approve(ctx, req.ID, hwAdmin, []HardwareLineQuantity{{pi.ID, 1}, {wires.ID, 4}}, "one Pi each")
	if err != nil {
		t.Fatal(err)
	}
	if approved.Status != HardwareRequestApproved || approved.PickupBy == nil || approved.Expired {
		t.Fatalf("approved = %+v", approved)
	}
	if got := itemByName(t, s, "Raspberry Pi 5"); got.Held != 1 || got.Available() != 2 {
		t.Fatalf("held: %+v, want 1 held, 2 available", got)
	}

	// A lapsed hold stops counting, and the request reads as expired.
	if _, err := s.db.ExecContext(ctx, `UPDATE hardware_requests SET pickup_by = now() - interval '1 minute' WHERE id = $1`, req.ID); err != nil {
		t.Fatal(err)
	}
	if got := itemByName(t, s, "Raspberry Pi 5").Available(); got != 3 {
		t.Fatalf("lapsed hold: %d Pis available, want 3", got)
	}
	if expired, err := s.List(ctx, HardwareFilterExpired, ""); err != nil || len(expired) != 1 || !expired[0].Expired {
		t.Fatalf("expired tab = %+v, %v", expired, err)
	}

	if _, err := s.Checkout(ctx, req.ID, hwAdmin, HardwareCheckout{Lines: []HardwareLineQuantity{{pi.ID, 1}}, LicenseUserID: hwBob}); !errors.Is(err, ErrHardwareLicenseHolder) {
		t.Fatalf("license from outside the team: err = %v, want ErrHardwareLicenseHolder", err)
	}
	out, err := s.Checkout(ctx, req.ID, hwAdmin, HardwareCheckout{
		Lines:         []HardwareLineQuantity{{pi.ID, 2}, {wires.ID, 4}},
		LicenseUserID: hwCarol, LicenseSlot: "B4",
	})
	if err != nil {
		t.Fatal(err)
	}
	if out.Status != HardwareRequestCheckedOut || out.LicenseSlot != "B4" || out.CheckedOutByEmail == nil {
		t.Fatalf("checked out = %+v", out)
	}
	if got := itemByName(t, s, "Raspberry Pi 5"); got.Out != 2 || got.Held != 0 || got.Available() != 1 {
		t.Fatalf("out: %+v, want 2 out, 1 available", got)
	}
	if got := itemByName(t, s, "Jumper wires"); got.Given != 4 || got.Available() != 6 {
		t.Fatalf("given: %+v, want 4 given, 6 available", got)
	}

	if _, err := s.Return(ctx, req.ID, HardwareReturn{Lines: []HardwareLineQuantity{{pi.ID, 3}}}); !errors.Is(err, ErrHardwareOverReturn) {
		t.Fatalf("returning 3 of 2: err = %v, want ErrHardwareOverReturn", err)
	}
	partial, err := s.Return(ctx, req.ID, HardwareReturn{Lines: []HardwareLineQuantity{{pi.ID, 1}}})
	if err != nil || partial.Status != HardwareRequestCheckedOut {
		t.Fatalf("partial return = %+v, %v", partial, err)
	}
	closed, err := s.Return(ctx, req.ID, HardwareReturn{LicenseReturned: true, Close: true, Notes: "one Pi lost"})
	if err != nil {
		t.Fatal(err)
	}
	if closed.Status != HardwareRequestReturned || closed.LicenseReturnedAt == nil || closed.ReturnNotes != "one Pi lost" {
		t.Fatalf("closed = %+v", closed)
	}
	if got := itemByName(t, s, "Raspberry Pi 5"); got.Out != 0 || got.Missing != 1 || got.Available() != 2 {
		t.Fatalf("closed short: %+v, want 1 missing, 2 available", got)
	}

	if err := s.DeleteItem(ctx, pi.ID); !errors.Is(err, ErrConflict) {
		t.Fatalf("deleting a requested item: err = %v, want ErrConflict", err)
	}
	if err := s.DeleteItem(ctx, hidden.ID); err != nil {
		t.Fatalf("deleting an unrequested item: %v", err)
	}

	counts, err := s.Counts(ctx)
	if err != nil || counts.Closed != 1 {
		t.Fatalf("counts = %+v, %v; want one closed", counts, err)
	}
	if found, err := s.List(ctx, HardwareFilterAll, "carol"); err != nil || len(found) != 1 {
		t.Fatalf("search by name = %v, %v", found, err)
	}
}

// Two desks approving the last unit for different teams at once: exactly one
// wins, the other is told the stock is gone.
func TestIntegrationHardwareApproveRace(t *testing.T) {
	s := seedHardwareIntegration(t)
	ctx := context.Background()

	pi := &HardwareItem{Name: "Raspberry Pi 5", Quantity: 1}
	if err := s.CreateItem(ctx, pi); err != nil {
		t.Fatal(err)
	}
	var reqs []string
	for _, member := range []string{hwAlice, hwCarol} {
		r, err := s.CreateRequest(ctx, member, []string{member}, []HardwareLineQuantity{{pi.ID, 1}}, json.RawMessage(`{}`))
		if err != nil {
			t.Fatal(err)
		}
		reqs = append(reqs, r.ID)
	}

	errs := make([]error, len(reqs))
	var wg sync.WaitGroup
	for i, id := range reqs {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, errs[i] = s.Approve(ctx, id, hwAdmin, []HardwareLineQuantity{{pi.ID, 1}}, "")
		}()
	}
	wg.Wait()

	var stock *HardwareStockError
	wins, losses := 0, 0
	for _, err := range errs {
		switch {
		case err == nil:
			wins++
		case errors.As(err, &stock) && errors.Is(err, ErrConflict):
			losses++
		default:
			t.Fatalf("unexpected error: %v", err)
		}
	}
	if wins != 1 || losses != 1 {
		t.Fatalf("wins = %d, losses = %d; want exactly one of each", wins, losses)
	}
}
