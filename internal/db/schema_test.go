package db

import (
	"context"
	"database/sql"
	"os"
	"testing"
)

// Runs against the db-integration job's database, migrated to this build's
// newest migration. It changes schema_migrations and puts it back.
func TestIntegrationSchemaBehind(t *testing.T) {
	dsn := os.Getenv("HARP_TEST_DSN")
	if dsn == "" {
		t.Skip("HARP_TEST_DSN not set; skipping database integration tests")
	}
	conn, err := sql.Open("pgx", dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Close() })
	ctx := context.Background()

	latest, err := latestMigration()
	if err != nil {
		t.Fatal(err)
	}
	set := func(version int64, dirty bool) {
		t.Helper()
		if _, err := conn.ExecContext(ctx, `UPDATE schema_migrations SET version = $1, dirty = $2`, version, dirty); err != nil {
			t.Fatal(err)
		}
	}
	t.Cleanup(func() { set(latest, false) })

	for _, tc := range []struct {
		name    string
		version int64
		dirty   bool
		want    bool
	}{
		{"current", latest, false, false},
		{"ahead", latest + 1, false, false},
		{"behind", latest - 1, false, true},
		{"dirty", latest, true, true},
	} {
		set(tc.version, tc.dirty)
		got, err := SchemaBehind(ctx, conn)
		if err != nil {
			t.Fatal(err)
		}
		if got != tc.want {
			t.Errorf("%s: SchemaBehind = %v, want %v", tc.name, got, tc.want)
		}
	}
}
