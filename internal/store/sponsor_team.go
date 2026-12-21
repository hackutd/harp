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

// SponsorTeamMember is someone signed in to the sponsor portal for a sponsor.
type SponsorTeamMember struct {
	UserID string `json:"user_id"`
	Email  string `json:"email"`
	// DisplayName is the name on their directory card, set only when the card
	// can be opened from the directory (saved with a company, not hidden).
	DisplayName       *string `json:"display_name"`
	PhotoPath         *string `json:"-"`
	ProfilePictureURL *string `json:"-"`
}

// ListMembers returns the sponsor users whose active access belongs to
// sponsorID, by email. Access is resolved as FindActive does, so an exact
// email entry for another sponsor wins over this sponsor's domain.
func (s *SponsorTeamStore) ListMembers(ctx context.Context, sponsorID string) ([]SponsorTeamMember, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	rows, err := scoped(s.db).QueryContext(ctx, `
		SELECT u.id, u.email,
			CASE WHEN p.display_name <> '' AND dm.sponsor_id IS NOT NULL
				AND NOT (dm.hidden_by_admin OR dm.hidden_by_self) THEN p.display_name END,
			u.photo_path, u.profile_picture_url
		FROM users u
		CROSS JOIN LATERAL (
			SELECT sa.sponsor_id FROM sponsor_access sa
			WHERE sa.hackathon_id = @hackathon_id AND sa.expires_at > now()
			  AND (sa.email = u.email OR sa.domain = split_part(u.email, '@', 2)::citext)
			ORDER BY sa.email IS NULL
			LIMIT 1
		) a
		LEFT JOIN directory_profiles p ON p.user_id = u.id
		LEFT JOIN directory_memberships dm ON dm.user_id = u.id AND dm.hackathon_id = @hackathon_id
		WHERE u.role = 'sponsor' AND a.sponsor_id = $1
		ORDER BY u.email`, sponsorID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	members := []SponsorTeamMember{}
	for rows.Next() {
		var m SponsorTeamMember
		if err := rows.Scan(&m.UserID, &m.Email, &m.DisplayName, &m.PhotoPath, &m.ProfilePictureURL); err != nil {
			return nil, err
		}
		members = append(members, m)
	}
	return members, rows.Err()
}
