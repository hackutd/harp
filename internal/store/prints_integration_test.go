package store

import (
	"context"
	"encoding/json"
	"errors"
	"testing"
)

func seedPrintsIntegration(t *testing.T) *PrintsStore {
	db := integrationDB(t)
	t.Cleanup(func() { db.Close() })
	seedIntegration(t, db)
	if _, err := db.ExecContext(context.Background(), `TRUNCATE printers, print_jobs CASCADE`); err != nil {
		t.Fatal(err)
	}
	return &PrintsStore{db: db}
}

// Someone who joins after the team sent a print sees it, since it counts
// toward their cap, and can cancel it; before joining they can't.
func TestIntegrationPrintLateJoiner(t *testing.T) {
	s := seedPrintsIntegration(t)
	ctx := context.Background()

	file := PrintFile{Path: "hackathons/x/prints/a/1.stl", Name: "mount.stl", Triangles: 12, SizeMM: [3]float64{40, 20, 10}}
	team := seedTeam(t, s.db, "Duo", hwAlice)
	job, err := s.CreateJob(ctx, hwAlice, team, []string{hwAlice}, file, 1, json.RawMessage(`{}`))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Cancel(ctx, job.ID, hwBob); !errors.Is(err, ErrNotFound) {
		t.Fatalf("an outsider cancelling: err = %v, want ErrNotFound", err)
	}
	if _, err := s.db.ExecContext(ctx, `INSERT INTO team_members (team_id, user_id) VALUES ($1, $2)`, team, hwBob); err != nil {
		t.Fatal(err)
	}
	if mine, err := s.ListForUser(ctx, hwBob); err != nil || len(mine) != 1 || mine[0].ID != job.ID {
		t.Fatalf("Bob's prints after joining = %+v, %v; want the team's one", mine, err)
	}
	if cancelled, err := s.Cancel(ctx, job.ID, hwBob); err != nil || cancelled.Status != PrintCancelled {
		t.Fatalf("Bob cancelling = %+v, %v", cancelled, err)
	}
}

func TestIntegrationPrintLifecycle(t *testing.T) {
	s := seedPrintsIntegration(t)
	ctx := context.Background()

	file := PrintFile{Path: "hackathons/x/prints/a/1.stl", Name: "mount.stl", Triangles: 12, SizeMM: [3]float64{40, 20, 10}}
	duo := seedTeam(t, s.db, "Duo", hwAlice, hwCarol)
	first, err := s.CreateJob(ctx, hwAlice, duo, []string{hwAlice, hwCarol}, file, 2, json.RawMessage(`{}`))
	if err != nil {
		t.Fatal(err)
	}
	if first.Status != PrintPending || len(first.Members) != 2 || first.SizeMM != file.SizeMM || first.Copies != 2 {
		t.Fatalf("created job = %+v", first)
	}
	second, err := s.CreateJob(ctx, hwCarol, duo, []string{hwCarol}, file, 1, json.RawMessage(`{}`))
	if err != nil {
		t.Fatal(err)
	}
	if second.TeamName == nil || *second.TeamName != "Duo" {
		t.Fatalf("team name = %v, want Duo", second.TeamName)
	}

	if n, err := s.CountActiveForTeam(ctx, duo); err != nil || n != 2 {
		t.Fatalf("CountActiveForTeam = %d, %v; want 2", n, err)
	}

	// Approving both queues them first submitted, first printed.
	for _, id := range []string{first.ID, second.ID} {
		if _, err := s.Act(ctx, id, hwAdmin, PrintApprove, PrintActionInput{}); err != nil {
			t.Fatal(err)
		}
	}
	queued, err := s.GetJob(ctx, second.ID)
	if err != nil {
		t.Fatal(err)
	}
	if queued.QueuePosition == nil || *queued.QueuePosition != 1 {
		t.Fatalf("second job's queue position = %v, want 1", queued.QueuePosition)
	}

	// A second approval of the same job has nothing to move.
	if _, err := s.Act(ctx, first.ID, hwAdmin, PrintApprove, PrintActionInput{}); !errors.Is(err, ErrPrintJobState) {
		t.Fatalf("re-approve: got %v, want ErrPrintJobState", err)
	}

	printer := &Printer{Name: "Printer 1"}
	if err := s.CreatePrinter(ctx, printer); err != nil {
		t.Fatal(err)
	}
	start := PrintActionInput{PrinterID: printer.ID, EstMinutes: 90}
	started, err := s.Act(ctx, first.ID, hwAdmin, PrintStart, start)
	if err != nil {
		t.Fatal(err)
	}
	if started.PrinterName == nil || *started.PrinterName != "Printer 1" || started.StartedAt == nil {
		t.Fatalf("started job = %+v", started)
	}
	if _, err := s.Act(ctx, second.ID, hwAdmin, PrintStart, start); !errors.Is(err, ErrPrinterBusy) {
		t.Fatalf("second start on a busy printer: got %v, want ErrPrinterBusy", err)
	}
	if err := s.DeletePrinter(ctx, printer.ID); !errors.Is(err, ErrPrinterBusy) {
		t.Fatalf("deleting a busy printer: got %v, want ErrPrinterBusy", err)
	}
	offline := &Printer{Name: "Printer 2", Offline: true, DisplayOrder: 1}
	if err := s.CreatePrinter(ctx, offline); err != nil {
		t.Fatal(err)
	}
	states, err := s.PrinterStates(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(states) != 2 || states[0].Status != "printing" || states[1].Status != "offline" {
		t.Fatalf("PrinterStates = %+v, want Printer 1 printing, Printer 2 offline", states)
	}
	clock, err := s.QueueClock(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(clock.Running) != 1 || *clock.Running[0].EstMinutes != 90 || clock.IdlePrinters != 0 || clock.AvgMinutes != 90 {
		t.Fatalf("QueueClock = %+v, want one 90-minute print running, no idle printers", clock)
	}

	// A failed print goes back ahead of the newer one, off the printer.
	retried, err := s.Act(ctx, first.ID, hwAdmin, PrintRetry, PrintActionInput{Message: "Warped"})
	if err != nil {
		t.Fatal(err)
	}
	if retried.Status != PrintQueued || retried.PrinterID != nil || retried.QueuePosition == nil || *retried.QueuePosition != 0 {
		t.Fatalf("retried job = %+v", retried)
	}

	// Sent back for changes, the team can answer in words and it returns to
	// review with the same file.
	if _, err := s.Act(ctx, first.ID, hwAdmin, PrintRequestChanges, PrintActionInput{Message: "Too thin"}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Reply(ctx, first.ID, hwBob, "It's fine"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("reply by someone off the team: got %v, want ErrNotFound", err)
	}
	replied, err := s.Reply(ctx, first.ID, hwCarol, "The walls are 2 mm, print it as is")
	if err != nil {
		t.Fatal(err)
	}
	if replied.Status != PrintPending || replied.TeamMessage != "The walls are 2 mm, print it as is" ||
		replied.StaffMessage != "Too thin" || replied.FileName != first.FileName {
		t.Fatalf("replied job = %+v", replied)
	}
	if _, err := s.Reply(ctx, first.ID, hwCarol, "Again"); !errors.Is(err, ErrPrintJobState) {
		t.Fatalf("reply to a job in review: got %v, want ErrPrintJobState", err)
	}

	// Or it re-uploads, with a note or without one, which clears the reply.
	if _, err := s.Act(ctx, first.ID, hwAdmin, PrintRequestChanges, PrintActionInput{Message: "Still too thin"}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.ReplaceFile(ctx, first.ID, hwBob, file, ""); !errors.Is(err, ErrNotFound) {
		t.Fatalf("re-upload by someone off the team: got %v, want ErrNotFound", err)
	}
	fixed := file
	fixed.Name = "mount-v2.stl"
	replaced, err := s.ReplaceFile(ctx, first.ID, hwCarol, fixed, "")
	if err != nil {
		t.Fatal(err)
	}
	if replaced.Status != PrintPending || replaced.FileName != "mount-v2.stl" || replaced.TeamMessage != "" {
		t.Fatalf("replaced job = %+v", replaced)
	}

	// Through to pickup.
	for _, step := range []struct {
		action PrintAction
		in     PrintActionInput
	}{{PrintApprove, PrintActionInput{}}, {PrintStart, start}, {PrintDone, PrintActionInput{}}, {PrintPickUp, PrintActionInput{}}} {
		if _, err := s.Act(ctx, first.ID, hwAdmin, step.action, step.in); err != nil {
			t.Fatalf("%s: %v", step.action, err)
		}
	}
	done, err := s.List(ctx, PrintFilterDone, "mount-v2")
	if err != nil {
		t.Fatal(err)
	}
	if len(done) != 1 || done[0].Status != PrintPickedUp || done[0].PickedUpAt == nil {
		t.Fatalf("done tab = %+v", done)
	}

	// Cancelling is the team's, and only before printing.
	if _, err := s.Cancel(ctx, second.ID, hwCarol); err != nil {
		t.Fatal(err)
	}
	c, err := s.Counts(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if c != (PrintJobCounts{Done: 2}) {
		t.Fatalf("Counts = %+v", c)
	}
}
