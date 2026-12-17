package db

import (
	"context"
	"database/sql"
	"fmt"
	"strconv"
	"strings"

	"github.com/hackutd/harp/cmd/migrate/migrations"
)

// SchemaBehind reports whether the database is on an older migration than the
// newest one in this build, stopped partway through one (dirty), or was never
// migrated. A database ahead of the build is fine: migrations go out first.
func SchemaBehind(ctx context.Context, db *sql.DB) (bool, error) {
	latest, err := latestMigration()
	if err != nil {
		return false, err
	}
	var migrated bool
	if err := db.QueryRowContext(ctx, `SELECT to_regclass('public.schema_migrations') IS NOT NULL`).Scan(&migrated); err != nil {
		return false, fmt.Errorf("looking for schema_migrations: %w", err)
	}
	if !migrated {
		return true, nil
	}
	var applied sql.NullInt64
	var dirty sql.NullBool
	if err := db.QueryRowContext(ctx, `SELECT max(version), bool_or(dirty) FROM public.schema_migrations`).Scan(&applied, &dirty); err != nil {
		return false, fmt.Errorf("reading schema version: %w", err)
	}
	return !applied.Valid || applied.Int64 < latest || dirty.Bool, nil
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
