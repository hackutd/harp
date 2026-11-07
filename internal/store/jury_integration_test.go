package store

import (
	"context"
	"testing"
)

func TestIntegrationJuryImport(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	seedIntegration(t, db)
	ctx := context.Background()
	if _, err := db.ExecContext(ctx, `TRUNCATE jury_tables`); err != nil {
		t.Fatal(err)
	}
	jury := &JuryStore{db: db}
	const aliceID = "11111111-1111-1111-1111-111111111111"

	first := []JuryTable{
		{Table: "10", Email: "alice@example.com", Project: "Bots"},
		{Table: "2", Email: "alice@example.com", Project: "Other"},
		{Table: "10", Email: "guest@example.com", Name: "Guest"},
	}

	dry, err := jury.Import(ctx, first, true)
	if err != nil {
		t.Fatal(err)
	}
	if len(dry.Added) != 3 || dry.Report.People != 2 || dry.Report.Matched != 1 {
		t.Fatalf("dry run should report the import: %+v", dry)
	}
	if report, _ := jury.Report(ctx); report.People != 0 {
		t.Fatalf("dry run must not keep anything: %+v", report)
	}

	got, err := jury.Import(ctx, first, false)
	if err != nil {
		t.Fatal(err)
	}
	if len(got.Added) != 3 || got.Report.Tables != 2 || len(got.Report.Unmatched) != 1 || got.Report.Unmatched[0].Email != "guest@example.com" {
		t.Fatalf("first import: %+v", got)
	}

	// Emails match their account whatever the case.
	mine, err := jury.ForUser(ctx, aliceID)
	if err != nil {
		t.Fatal(err)
	}
	if len(mine) != 2 || mine[0].Table != "2" || mine[1].Table != "10" {
		t.Fatalf("alice's tables should come back in table order: %+v", mine)
	}

	// The guest moves to table 11 and a project is renamed: only the move is new.
	second := []JuryTable{
		{Table: "10", Email: "ALICE@example.com", Project: "Bots v2"},
		{Table: "2", Email: "alice@example.com", Project: "Other"},
		{Table: "11", Email: "guest@example.com", Name: "Guest"},
	}
	got, err = jury.Import(ctx, second, false)
	if err != nil {
		t.Fatal(err)
	}
	if len(got.Added) != 1 || got.Added[0].Table != "11" || got.Removed != 1 {
		t.Fatalf("re-import should add only the move and drop the old seat: %+v", got)
	}
	if mine, _ = jury.ForUser(ctx, aliceID); mine[1].Project != "Bots v2" {
		t.Fatalf("re-import should keep project names current: %+v", mine)
	}
}
