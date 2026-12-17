package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

// Sponsor's logo bytes are only loaded with a single sponsor, for the logo route
// to serve; lists fill HasLogo alone, and responses link to that route.
type Sponsor struct {
	ID              string `json:"id"`
	Name            string `json:"name"`
	Tier            string `json:"tier"`
	LogoData        string `json:"-"`
	LogoContentType string `json:"-"`
	HasLogo         bool   `json:"-"`
	WebsiteURL      string `json:"website_url"`
	Description     string `json:"description"`
	DisplayOrder    int    `json:"display_order"`
	// Hidden keeps the sponsor off the public sponsor wall; its challenge still lists.
	Hidden bool `json:"hidden"`
	// The sponsor has a challenge track iff ChallengeTitle is set.
	ChallengeTitle        string      `json:"challenge_title"`
	ChallengeStatement    string      `json:"challenge_statement"`
	ChallengeResourcesURL string      `json:"challenge_resources_url"`
	ChallengePrizes       TrackPrizes `json:"challenge_prizes"`
	CreatedAt             time.Time   `json:"created_at"`
	UpdatedAt             time.Time   `json:"updated_at"`
}

type SponsorsStore struct {
	db *sql.DB
}

func (s *SponsorsStore) List(ctx context.Context) ([]Sponsor, error) {

	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		SELECT id, name, tier, logo_data <> '', website_url, description, display_order, hidden,
			challenge_title, challenge_statement, challenge_resources_url, challenge_prizes, created_at, updated_at
		FROM sponsors
		WHERE hackathon_id = @hackathon_id
		ORDER BY display_order ASC
	`

	rows, err := scoped(s.db).QueryContext(ctx, query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var sponsors []Sponsor
	for rows.Next() {
		var sponsor Sponsor
		if err := rows.Scan(
			&sponsor.ID, &sponsor.Name, &sponsor.Tier, &sponsor.HasLogo,
			&sponsor.WebsiteURL, &sponsor.Description, &sponsor.DisplayOrder, &sponsor.Hidden,
			&sponsor.ChallengeTitle, &sponsor.ChallengeStatement, &sponsor.ChallengeResourcesURL, &sponsor.ChallengePrizes,
			&sponsor.CreatedAt, &sponsor.UpdatedAt,
		); err != nil {
			return nil, err
		}
		sponsors = append(sponsors, sponsor)
	}

	if sponsors == nil {
		sponsors = []Sponsor{}
	}

	return sponsors, rows.Err()
}

func (s *SponsorsStore) Create(ctx context.Context, sponsor *Sponsor) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		INSERT INTO sponsors (hackathon_id, name, tier, website_url, description, display_order, hidden,
			challenge_title, challenge_statement, challenge_resources_url, challenge_prizes)
		VALUES (@hackathon_id, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
		RETURNING id, created_at, updated_at
	`

	return scoped(s.db).QueryRowContext(ctx, query,
		sponsor.Name, sponsor.Tier, sponsor.WebsiteURL, sponsor.Description, sponsor.DisplayOrder, sponsor.Hidden,
		sponsor.ChallengeTitle, sponsor.ChallengeStatement, sponsor.ChallengeResourcesURL, sponsor.ChallengePrizes,
	).Scan(&sponsor.ID, &sponsor.CreatedAt, &sponsor.UpdatedAt)
}

func (s *SponsorsStore) Update(ctx context.Context, sponsor *Sponsor) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		UPDATE sponsors
		SET name = $1, tier = $2, website_url = $3, description = $4, display_order = $5, hidden = $6,
			challenge_title = $7, challenge_statement = $8, challenge_resources_url = $9, challenge_prizes = $10
		WHERE id = $11 AND hackathon_id = @hackathon_id
		RETURNING logo_data <> '', created_at, updated_at
	`

	err := scoped(s.db).QueryRowContext(ctx, query,
		sponsor.Name, sponsor.Tier, sponsor.WebsiteURL, sponsor.Description, sponsor.DisplayOrder, sponsor.Hidden,
		sponsor.ChallengeTitle, sponsor.ChallengeStatement, sponsor.ChallengeResourcesURL, sponsor.ChallengePrizes,
		sponsor.ID,
	).Scan(&sponsor.HasLogo, &sponsor.CreatedAt, &sponsor.UpdatedAt)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		}
		return err
	}

	return nil
}

func (s *SponsorsStore) Delete(ctx context.Context, id string) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `DELETE FROM sponsors WHERE id = $1 AND hackathon_id = @hackathon_id`

	result, err := scoped(s.db).ExecContext(ctx, query, id)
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

// RenameTier moves every sponsor in tier from to tier to. It returns
// ErrConflict when another sponsor already uses to (ignoring case), so a
// rename never silently merges two tiers.
func (s *SponsorsStore) RenameTier(ctx context.Context, from, to string) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	var taken bool
	err := scoped(s.db).QueryRowContext(ctx,
		`SELECT EXISTS (SELECT 1 FROM sponsors WHERE hackathon_id = @hackathon_id AND lower(tier) = lower($2) AND tier <> $1)`,
		from, to,
	).Scan(&taken)
	if err != nil {
		return err
	}
	if taken {
		return ErrConflict
	}

	_, err = scoped(s.db).ExecContext(ctx, `UPDATE sponsors SET tier = $2 WHERE tier = $1 AND hackathon_id = @hackathon_id`, from, to)
	return err
}

func (s *SponsorsStore) GetByID(ctx context.Context, id string) (*Sponsor, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		SELECT id, name, tier, logo_data, logo_content_type, website_url, description, display_order, hidden,
			challenge_title, challenge_statement, challenge_resources_url, challenge_prizes, created_at, updated_at
		FROM sponsors
		WHERE id = $1 AND hackathon_id = @hackathon_id
	`

	var sponsor Sponsor
	err := scoped(s.db).QueryRowContext(ctx, query, id).Scan(
		&sponsor.ID, &sponsor.Name, &sponsor.Tier, &sponsor.LogoData, &sponsor.LogoContentType,
		&sponsor.WebsiteURL, &sponsor.Description, &sponsor.DisplayOrder, &sponsor.Hidden,
		&sponsor.ChallengeTitle, &sponsor.ChallengeStatement, &sponsor.ChallengeResourcesURL, &sponsor.ChallengePrizes,
		&sponsor.CreatedAt, &sponsor.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	sponsor.HasLogo = sponsor.LogoData != ""

	return &sponsor, nil
}

func (s *SponsorsStore) UpdateLogo(ctx context.Context, id string, logoData string, logoContentType string) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `UPDATE sponsors SET logo_data = $1, logo_content_type = $2 WHERE id = $3 AND hackathon_id = @hackathon_id`

	result, err := scoped(s.db).ExecContext(ctx, query, logoData, logoContentType, id)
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

// ShareBooth records that userID shared their profile at sponsorID's booth.
// Sharing twice is a no-op; ErrNotFound when the sponsor doesn't exist, and
// ErrNotCheckedIn before userID checks in, so a photo of the booth QR (or a
// link built from the public sponsor ID) can't share from outside the venue.
func (s *SponsorsStore) ShareBooth(ctx context.Context, sponsorID, userID string) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	var found, checkedIn bool
	err := scoped(s.db).QueryRowContext(ctx, `
		WITH checked AS (
			SELECT EXISTS (SELECT 1 FROM sponsors WHERE id = $1 AND hackathon_id = @hackathon_id) AS found,
			       EXISTS (SELECT 1 FROM scans s
			               WHERE s.user_id = $2 AND s.hackathon_id = @hackathon_id
			                 AND s.scan_type IN (`+checkInScanTypesSQL+`)) AS ok
		), shared AS (
			INSERT INTO sponsor_booth_shares (sponsor_id, user_id)
			SELECT $1, $2 FROM checked WHERE found AND ok
			ON CONFLICT DO NOTHING
		)
		SELECT found, ok FROM checked`, sponsorID, userID).Scan(&found, &checkedIn)
	if err != nil {
		return err
	}
	if !found {
		return ErrNotFound
	}
	if !checkedIn {
		return ErrNotCheckedIn
	}
	return nil
}

// UnshareBooth withdraws userID's booth share with sponsorID, if any.
func (s *SponsorsStore) UnshareBooth(ctx context.Context, sponsorID, userID string) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	_, err := scoped(s.db).ExecContext(ctx, `
		DELETE FROM sponsor_booth_shares
		WHERE sponsor_id = $1 AND user_id = $2
		  AND sponsor_id IN (SELECT id FROM sponsors WHERE hackathon_id = @hackathon_id)`, sponsorID, userID)
	return err
}

// HasSharedBooth reports whether userID shared their profile at sponsorID's booth.
func (s *SponsorsStore) HasSharedBooth(ctx context.Context, sponsorID, userID string) (bool, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	var shared bool
	err := scoped(s.db).QueryRowContext(ctx, `
		SELECT EXISTS (SELECT 1 FROM sponsor_booth_shares b JOIN sponsors sp ON sp.id = b.sponsor_id
		               WHERE b.sponsor_id = $1 AND b.user_id = $2 AND sp.hackathon_id = @hackathon_id)`,
		sponsorID, userID).Scan(&shared)
	return shared, err
}
