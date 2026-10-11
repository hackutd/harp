package store

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
)

// SponsorAccess lets one email, or every email on one domain, sign in as a
// sponsor until ExpiresAt. Exactly one of Email and Domain is set.
type SponsorAccess struct {
	ID          string    `json:"id"`
	SponsorID   string    `json:"sponsor_id"`
	SponsorName string    `json:"sponsor_name"`
	Email       *string   `json:"email"`
	Domain      *string   `json:"domain"`
	ExpiresAt   time.Time `json:"expires_at"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}

type SponsorAccessStore struct {
	db *sql.DB
}

const sponsorAccessColumns = `
	sa.id, sa.sponsor_id, s.name, sa.email, sa.domain, sa.expires_at, sa.created_at, sa.updated_at`

func scanSponsorAccess(row interface{ Scan(...any) error }, access *SponsorAccess) error {
	return row.Scan(&access.ID, &access.SponsorID, &access.SponsorName, &access.Email, &access.Domain,
		&access.ExpiresAt, &access.CreatedAt, &access.UpdatedAt)
}

// mapSponsorAccessError turns a duplicate email/domain into ErrConflict and an
// unknown sponsor into ErrNotFound.
func mapSponsorAccessError(err error) error {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		switch pgErr.Code {
		case "23505":
			return ErrConflict
		case "23503":
			return ErrNotFound
		}
	}
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNotFound
	}
	return err
}

func (s *SponsorAccessStore) List(ctx context.Context) ([]SponsorAccess, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	rows, err := s.db.QueryContext(ctx, `
		SELECT`+sponsorAccessColumns+`
		FROM sponsor_access sa
		JOIN sponsors s ON s.id = sa.sponsor_id
		ORDER BY s.name, sa.domain NULLS LAST, sa.email`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	entries := []SponsorAccess{}
	for rows.Next() {
		var access SponsorAccess
		if err := scanSponsorAccess(rows, &access); err != nil {
			return nil, err
		}
		entries = append(entries, access)
	}
	return entries, rows.Err()
}

func (s *SponsorAccessStore) Create(ctx context.Context, access *SponsorAccess) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	err := s.db.QueryRowContext(ctx, `
		WITH sa AS (
			INSERT INTO sponsor_access (sponsor_id, email, domain, expires_at)
			VALUES ($1, $2, $3, $4)
			RETURNING *
		)
		SELECT`+sponsorAccessColumns+`
		FROM sa JOIN sponsors s ON s.id = sa.sponsor_id`,
		access.SponsorID, access.Email, access.Domain, access.ExpiresAt,
	).Scan(&access.ID, &access.SponsorID, &access.SponsorName, &access.Email, &access.Domain,
		&access.ExpiresAt, &access.CreatedAt, &access.UpdatedAt)
	return mapSponsorAccessError(err)
}

func (s *SponsorAccessStore) Update(ctx context.Context, access *SponsorAccess) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	err := s.db.QueryRowContext(ctx, `
		WITH sa AS (
			UPDATE sponsor_access
			SET sponsor_id = $1, email = $2, domain = $3, expires_at = $4
			WHERE id = $5
			RETURNING *
		)
		SELECT`+sponsorAccessColumns+`
		FROM sa JOIN sponsors s ON s.id = sa.sponsor_id`,
		access.SponsorID, access.Email, access.Domain, access.ExpiresAt, access.ID,
	).Scan(&access.ID, &access.SponsorID, &access.SponsorName, &access.Email, &access.Domain,
		&access.ExpiresAt, &access.CreatedAt, &access.UpdatedAt)
	return mapSponsorAccessError(err)
}

func (s *SponsorAccessStore) Delete(ctx context.Context, id string) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	result, err := s.db.ExecContext(ctx, `DELETE FROM sponsor_access WHERE id = $1`, id)
	if err != nil {
		return err
	}
	rows, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if rows == 0 {
		return ErrNotFound
	}
	return nil
}

// FindActive returns the unexpired entry granting email sponsor access, or
// ErrNotFound. An exact email entry wins over a domain entry. The domain is
// compared against everything after the @, so a lookalike domain never matches.
func (s *SponsorAccessStore) FindActive(ctx context.Context, email string) (*SponsorAccess, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	var access SponsorAccess
	err := scanSponsorAccess(s.db.QueryRowContext(ctx, `
		SELECT`+sponsorAccessColumns+`
		FROM sponsor_access sa
		JOIN sponsors s ON s.id = sa.sponsor_id
		WHERE sa.expires_at > now()
		  AND (sa.email = $1::citext OR sa.domain = split_part($1, '@', 2)::citext)
		ORDER BY sa.email IS NULL
		LIMIT 1`, email), &access)
	if err != nil {
		return nil, mapSponsorAccessError(err)
	}
	return &access, nil
}
