package db

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log"
	"strconv"
	"strings"
	"time"

	"github.com/golang-migrate/migrate/v4"
	migratepgx "github.com/golang-migrate/migrate/v4/database/pgx/v5"
	"github.com/golang-migrate/migrate/v4/source/iofs"

	"github.com/hackutd/harp/cmd/migrate/migrations"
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

// The demo keeps its bookkeeping outside the public schema, which every reset
// drops.
const (
	// demoResetAtKey holds when the demo was last rebuilt.
	demoResetAtKey = "reset_at"
	// demoResetClaimKey holds when a rebuild was claimed. It exists only while
	// one is running, or after one died halfway.
	demoResetClaimKey = "reset_claimed_at"
)

// demoResetRetry is how long a claimed reset has to finish before another
// instance may try again, so a reset that died halfway is not left that way.
const demoResetRetry = 10 * time.Minute

// ClaimDemoReset reports whether the caller should rebuild the demo data now:
// true when it has never been built or the last build is older than maxAge,
// and no other rebuild is running, whatever maxAge that one was claimed with.
// The claim is a single statement, so of several instances only one wins.
func ClaimDemoReset(ctx context.Context, db *sql.DB, maxAge time.Duration) (bool, error) {
	if _, err := db.ExecContext(ctx, `CREATE SCHEMA IF NOT EXISTS harp_demo`); err != nil {
		return false, fmt.Errorf("creating demo schema: %w", err)
	}
	if _, err := db.ExecContext(ctx, `
		CREATE TABLE IF NOT EXISTS harp_demo.state (key text PRIMARY KEY, at timestamptz NOT NULL)`); err != nil {
		return false, fmt.Errorf("creating demo state table: %w", err)
	}

	var key string
	err := db.QueryRowContext(ctx, `
		INSERT INTO harp_demo.state (key, at)
		SELECT $2, now()
		WHERE NOT EXISTS (
			SELECT 1 FROM harp_demo.state
			WHERE key = $1 AND at >= now() - make_interval(secs => $3::float8))
		ON CONFLICT (key) DO UPDATE SET at = EXCLUDED.at
		WHERE harp_demo.state.at < now() - make_interval(secs => $4::float8)
		RETURNING key`, demoResetAtKey, demoResetClaimKey, maxAge.Seconds(), demoResetRetry.Seconds()).Scan(&key)
	if err == sql.ErrNoRows {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("claiming demo reset: %w", err)
	}
	return true, nil
}

// ResetDemo drops the whole public schema, migrates it from nothing and seeds
// it, so nothing a visitor changed survives and the schema always matches the
// running release. addr is the database db is connected to. Like Seed, it
// exits the process on failure, so run it in its own process.
func ResetDemo(storage store.Storage, db *sql.DB, addr string) {
	ctx := context.Background()

	// Until this rebuild finishes there is no good build, so one that dies
	// halfway is retried instead of standing until the next scheduled reset.
	if _, err := db.ExecContext(ctx, `DELETE FROM harp_demo.state WHERE key = $1`, demoResetAtKey); err != nil {
		log.Fatalf("failed to clear demo reset stamp: %v", err)
	}
	if _, err := db.ExecContext(ctx, `DROP SCHEMA IF EXISTS public CASCADE`); err != nil {
		log.Fatalf("failed to drop demo schema: %v", err)
	}
	if _, err := db.ExecContext(ctx, `CREATE SCHEMA public`); err != nil {
		log.Fatalf("failed to create demo schema: %v", err)
	}
	if err := migrateUp(addr); err != nil {
		log.Fatalf("failed to migrate demo schema: %v", err)
	}

	// Connections opened before the drop hold statements prepared against
	// types that no longer exist.
	idle := db.Stats().Idle
	db.SetMaxIdleConns(0)
	db.SetMaxIdleConns(max(idle, 2))

	Seed(storage, db)

	if _, err := db.ExecContext(ctx, `
		INSERT INTO harp_demo.state (key, at) VALUES ($1, now())
		ON CONFLICT (key) DO UPDATE SET at = EXCLUDED.at`, demoResetAtKey); err != nil {
		log.Fatalf("failed to stamp demo reset: %v", err)
	}
	if _, err := db.ExecContext(ctx, `DELETE FROM harp_demo.state WHERE key = $1`, demoResetClaimKey); err != nil {
		log.Fatalf("failed to release demo reset claim: %v", err)
	}
}

// DemoSchemaBehind reports whether the database is on an older migration than
// the newest one in this build, which is the case right after a release that
// adds one, and on a database that was never migrated.
func DemoSchemaBehind(ctx context.Context, db *sql.DB) (bool, error) {
	latest, err := latestMigration()
	if err != nil {
		return false, err
	}
	var migrated bool
	if err := db.QueryRowContext(ctx, `SELECT to_regclass('public.schema_migrations') IS NOT NULL`).Scan(&migrated); err != nil {
		return false, fmt.Errorf("looking for demo schema: %w", err)
	}
	if !migrated {
		return true, nil
	}
	var applied sql.NullInt64
	if err := db.QueryRowContext(ctx, `SELECT max(version) FROM public.schema_migrations`).Scan(&applied); err != nil {
		return false, fmt.Errorf("reading demo schema version: %w", err)
	}
	return !applied.Valid || applied.Int64 < latest, nil
}

func latestMigration() (int64, error) {
	entries, err := migrations.FS.ReadDir(".")
	if err != nil {
		return 0, err
	}
	var latest int64
	for _, entry := range entries {
		prefix, _, _ := strings.Cut(entry.Name(), "_")
		version, err := strconv.ParseInt(prefix, 10, 64)
		if err != nil {
			return 0, fmt.Errorf("migration %q has no version: %w", entry.Name(), err)
		}
		latest = max(latest, version)
	}
	return latest, nil
}

// migrateUp applies every migration over its own connection, which the
// migrate library closes when it is done.
func migrateUp(addr string) error {
	conn, err := sql.Open("pgx", addr)
	if err != nil {
		return err
	}
	driver, err := migratepgx.WithInstance(conn, &migratepgx.Config{})
	if err != nil {
		conn.Close()
		return err
	}
	source, err := iofs.New(migrations.FS, ".")
	if err != nil {
		driver.Close()
		return err
	}
	m, err := migrate.NewWithInstance("iofs", source, "pgx5", driver)
	if err != nil {
		driver.Close()
		return err
	}
	upErr := m.Up()
	srcErr, dbErr := m.Close()
	return errors.Join(upErr, srcErr, dbErr)
}
