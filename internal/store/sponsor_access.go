package store

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
)

// SponsorAccess lets one email, or every email on one domain, sign in as a
// sponsor until ExpiresAt. Exactly one of Email and Domain is set.
type SponsorAccess struct {
	ID          string    `json:"id"`
	SponsorID   string    `json:"sponsor_id"`
	SponsorName string    `json:"sponsor_name"`
	SponsorTier string    `json:"sponsor_tier"`
	Email       *string   `json:"email"`
	Domain      *string   `json:"domain"`
	ExpiresAt   time.Time `json:"expires_at"`
	// OnsiteInterviews grants on-site interviews to a sponsor below Title and
	// Platinum, which always have them (see CanInterviewOnsite).
	OnsiteInterviews bool      `json:"onsite_interviews"`
	CreatedAt        time.Time `json:"created_at"`
	UpdatedAt        time.Time `json:"updated_at"`
}

// CanInterviewOnsite reports whether this sponsor may interview hackers at the
// event: Title and Platinum always may, anyone else only by special offer.
func (a *SponsorAccess) CanInterviewOnsite() bool {
	return a.OnsiteInterviews || strings.EqualFold(a.SponsorTier, "Title") || strings.EqualFold(a.SponsorTier, "Platinum")
}

type SponsorAccessStore struct {
	db *sql.DB
}

const sponsorAccessColumns = `
	sa.id, sa.sponsor_id, s.name, s.tier, sa.email, sa.domain, sa.expires_at, sa.onsite_interviews, sa.created_at, sa.updated_at`

func scanSponsorAccess(row interface{ Scan(...any) error }, access *SponsorAccess) error {
	return row.Scan(&access.ID, &access.SponsorID, &access.SponsorName, &access.SponsorTier, &access.Email, &access.Domain,
		&access.ExpiresAt, &access.OnsiteInterviews, &access.CreatedAt, &access.UpdatedAt)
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

	rows, err := scoped(s.db).QueryContext(ctx, `
		SELECT`+sponsorAccessColumns+`
		FROM sponsor_access sa
		JOIN sponsors s ON s.id = sa.sponsor_id
		WHERE sa.hackathon_id = @hackathon_id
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

	// Selecting the sponsor keeps access to one of this hackathon's sponsors:
	// any other comes back as no row, ErrNotFound.
	err := scanSponsorAccess(scoped(s.db).QueryRowContext(ctx, `
		WITH sa AS (
			INSERT INTO sponsor_access (hackathon_id, sponsor_id, email, domain, expires_at, onsite_interviews)
			SELECT hackathon_id, id, $2, $3, $4, $5 FROM sponsors WHERE id = $1 AND hackathon_id = @hackathon_id
			RETURNING *
		)
		SELECT`+sponsorAccessColumns+`
		FROM sa JOIN sponsors s ON s.id = sa.sponsor_id`,
		access.SponsorID, access.Email, access.Domain, access.ExpiresAt, access.OnsiteInterviews,
	), access)
	return mapSponsorAccessError(err)
}

func (s *SponsorAccessStore) Update(ctx context.Context, access *SponsorAccess) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	err := scanSponsorAccess(scoped(s.db).QueryRowContext(ctx, `
		WITH sa AS (
			UPDATE sponsor_access
			SET sponsor_id = $1, email = $2, domain = $3, expires_at = $4, onsite_interviews = $5
			WHERE id = $6 AND hackathon_id = @hackathon_id
			  AND EXISTS (SELECT 1 FROM sponsors WHERE id = $1 AND hackathon_id = @hackathon_id)
			RETURNING *
		)
		SELECT`+sponsorAccessColumns+`
		FROM sa JOIN sponsors s ON s.id = sa.sponsor_id`,
		access.SponsorID, access.Email, access.Domain, access.ExpiresAt, access.OnsiteInterviews, access.ID,
	), access)
	return mapSponsorAccessError(err)
}

func (s *SponsorAccessStore) Delete(ctx context.Context, id string) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	result, err := scoped(s.db).ExecContext(ctx, `DELETE FROM sponsor_access WHERE id = $1 AND hackathon_id = @hackathon_id`, id)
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
	err := scanSponsorAccess(scoped(s.db).QueryRowContext(ctx, `
		SELECT`+sponsorAccessColumns+`
		FROM sponsor_access sa
		JOIN sponsors s ON s.id = sa.sponsor_id
		WHERE sa.hackathon_id = @hackathon_id AND sa.expires_at > now()
		  AND (sa.email = $1::citext OR sa.domain = split_part($1, '@', 2)::citext)
		ORDER BY sa.email IS NULL
		LIMIT 1`, email), &access)
	if err != nil {
		return nil, mapSponsorAccessError(err)
	}
	return &access, nil
}
