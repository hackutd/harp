package store

import (
	"context"
	"database/sql"
	"strings"
	"time"
)

// SponsorApplicantNote is one recruiter's note on an applicant, shared with
// everyone signed in for the same sponsor.
type SponsorApplicantNote struct {
	AuthorID    string    `json:"author_id"`
	AuthorEmail string    `json:"author_email"`
	Notes       string    `json:"notes"`
	UpdatedAt   time.Time `json:"updated_at"`
}

// SponsorTeamStore holds what a sponsor's team keeps about applicants: their
// notes, their stars, and who they have already looked at.
type SponsorTeamStore struct {
	db *sql.DB
}

// ListNotes returns the sponsor's notes on one applicant, latest edit first.
func (s *SponsorTeamStore) ListNotes(ctx context.Context, sponsorID, applicationID string) ([]SponsorApplicantNote, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	rows, err := s.db.QueryContext(ctx, `
		SELECT n.author_id, u.email, n.notes, n.updated_at
		FROM sponsor_applicant_notes n
		JOIN users u ON u.id = n.author_id
		WHERE n.sponsor_id = $1 AND n.application_id = $2
		ORDER BY n.updated_at DESC`, sponsorID, applicationID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	notes := []SponsorApplicantNote{}
	for rows.Next() {
		var n SponsorApplicantNote
		if err := rows.Scan(&n.AuthorID, &n.AuthorEmail, &n.Notes, &n.UpdatedAt); err != nil {
			return nil, err
		}
		notes = append(notes, n)
	}
	return notes, rows.Err()
}

// SaveNote writes the author's note on an applicant; a blank note deletes it.
func (s *SponsorTeamStore) SaveNote(ctx context.Context, sponsorID, applicationID, authorID, notes string) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	if strings.TrimSpace(notes) == "" {
		_, err := s.db.ExecContext(ctx, `
			DELETE FROM sponsor_applicant_notes
			WHERE sponsor_id = $1 AND application_id = $2 AND author_id = $3`,
			sponsorID, applicationID, authorID)
		return err
	}
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO sponsor_applicant_notes (sponsor_id, application_id, author_id, notes)
		VALUES ($1, $2, $3, $4)
		ON CONFLICT (sponsor_id, application_id, author_id)
		DO UPDATE SET notes = EXCLUDED.notes`,
		sponsorID, applicationID, authorID, notes)
	return err
}

// SetStar stars or unstars an applicant for the whole sponsor team. Both
// directions are idempotent.
func (s *SponsorTeamStore) SetStar(ctx context.Context, sponsorID, applicationID, userID string, starred bool) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	if !starred {
		_, err := s.db.ExecContext(ctx, `
			DELETE FROM sponsor_applicant_stars
			WHERE sponsor_id = $1 AND application_id = $2`, sponsorID, applicationID)
		return err
	}
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO sponsor_applicant_stars (sponsor_id, application_id, starred_by)
		VALUES ($1, $2, $3)
		ON CONFLICT (sponsor_id, application_id) DO NOTHING`,
		sponsorID, applicationID, userID)
	return err
}

// SetViewed marks or unmarks an applicant as viewed for the whole sponsor
// team. Both directions are idempotent.
func (s *SponsorTeamStore) SetViewed(ctx context.Context, sponsorID, applicationID, userID string, viewed bool) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	if !viewed {
		_, err := s.db.ExecContext(ctx, `
			DELETE FROM sponsor_applicant_views
			WHERE sponsor_id = $1 AND application_id = $2`, sponsorID, applicationID)
		return err
	}
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO sponsor_applicant_views (sponsor_id, application_id, viewed_by)
		VALUES ($1, $2, $3)
		ON CONFLICT (sponsor_id, application_id) DO NOTHING`,
		sponsorID, applicationID, userID)
	return err
}
