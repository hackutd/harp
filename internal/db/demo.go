package db

import (
	"context"
	"database/sql"
	"fmt"
	"log"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/hackutd/harp/internal/store"
)

// The accounts the public demo signs visitors into. Both are seeded rows, so
// they come back with every reset.
const (
	DemoSuperAdminSuperTokensID = seedUserPrefix + "superadmin-1"
	// hacker-81 is application index 80: accepted, RSVP confirmed, checked in.
	// The seed leaves decisions unreleased, so this hacker reads "under review"
	// until the visitor releases decisions as the super admin.
	DemoHackerSuperTokensID = seedUserPrefix + "hacker-81"
)

// demoResetAtKey holds when the demo data was last rebuilt.
const demoResetAtKey = "demo_reset_at"

// demoResetClaimKey holds when a rebuild was claimed. It exists only while one
// is running, or after one died halfway.
const demoResetClaimKey = "demo_reset_claimed_at"

// demoKeptTables survive a demo reset: the migration bookkeeping, and tables
// whose default rows only migrations insert.
var demoKeptTables = []string{"schema_migrations", "settings", "schedule_tags", "hacker_links"}

// demoResetRetry is how long a claimed reset has to finish before another
// instance may try again, so a reset that died halfway is not left that way.
const demoResetRetry = 10 * time.Minute

// ClaimDemoReset reports whether the caller should rebuild the demo data now:
// true when it has never been built or the last build is older than maxAge,
// and no other rebuild is running, whatever maxAge that one was claimed with.
// The claim is a single statement, so of several instances only one wins.
func ClaimDemoReset(ctx context.Context, db *sql.DB, maxAge time.Duration) (bool, error) {
	var key string
	err := db.QueryRowContext(ctx, `
		INSERT INTO settings (key, value)
		SELECT $2, to_jsonb(now())
		WHERE NOT EXISTS (
			SELECT 1 FROM settings
			WHERE key = $1 AND (value #>> '{}')::timestamptz >= now() - make_interval(secs => $3::float8))
		ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
		WHERE (settings.value #>> '{}')::timestamptz < now() - make_interval(secs => $4::float8)
		RETURNING key`, demoResetAtKey, demoResetClaimKey, maxAge.Seconds(), demoResetRetry.Seconds()).Scan(&key)
	if err == sql.ErrNoRows {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("claiming demo reset: %w", err)
	}
	return true, nil
}

// ResetDemo throws away everything visitors changed and seeds the demo again.
// Like Seed, it exits the process on failure, so run it in its own process.
func ResetDemo(storage store.Storage, db *sql.DB) {
	ctx := context.Background()

	// The product's own full reset puts the settings back to their defaults.
	all := store.ResetOptions{
		Applications: true, Scans: true, ScanTypes: true, Schedule: true, Notifications: true,
		Settings: true, Sponsors: true, FAQs: true, Referrals: true, Config: true,
	}
	if _, err := storage.Hackathon.Reset(ctx, all); err != nil {
		log.Fatalf("failed to reset hackathon: %v", err)
	}

	tables, err := demoTablesToTruncate(ctx, db)
	if err != nil {
		log.Fatalf("failed to list tables: %v", err)
	}
	if len(tables) > 0 {
		if _, err := db.ExecContext(ctx, "TRUNCATE TABLE "+strings.Join(tables, ", ")+" CASCADE"); err != nil {
			log.Fatalf("failed to truncate demo tables: %v", err)
		}
	}

	Seed(storage, db)

	if _, err := db.ExecContext(ctx, `
		INSERT INTO settings (key, value) VALUES ($1, to_jsonb(now()))
		ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, demoResetAtKey); err != nil {
		log.Fatalf("failed to stamp demo reset: %v", err)
	}
	if _, err := db.ExecContext(ctx, `DELETE FROM settings WHERE key = $1`, demoResetClaimKey); err != nil {
		log.Fatalf("failed to release demo reset claim: %v", err)
	}
}

func demoTablesToTruncate(ctx context.Context, db *sql.DB) ([]string, error) {
	rows, err := db.QueryContext(ctx, `
		SELECT tablename FROM pg_tables
		WHERE schemaname = 'public' AND tablename <> ALL(string_to_array($1, ','))
		ORDER BY tablename`, strings.Join(demoKeptTables, ","))
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var tables []string
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			return nil, err
		}
		tables = append(tables, pgx.Identifier{name}.Sanitize())
	}
	return tables, rows.Err()
}
