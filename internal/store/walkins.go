package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

type WalkIn struct {
	ID         string     `json:"id"`
	UserID     string     `json:"user_id"`
	QueuedAt   time.Time  `json:"queued_at"`
	PromotedAt *time.Time `json:"promoted_at"`
	PromotedBy *string    `json:"promoted_by"`
	Email      string     `json:"email"`
	Position   int        `json:"position"`
}

// WalkInState is where a user is in the walk-in flow.
type WalkInState int

const (
	WalkInNone WalkInState = iota
	WalkInQueued
	WalkInPromoted
)

type WalkInsStore struct {
	db *sql.DB
}

// State returns where a user is in the walk-in flow.
func (s *WalkInsStore) State(ctx context.Context, userID string) (WalkInState, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query, args, err := bindHackathon(ctx, s.db, `
		SELECT promoted_at IS NOT NULL
		FROM walk_ins
		WHERE user_id = $1 AND hackathon_id = @hackathon_id
	`, userID)
	if err != nil {
		return WalkInNone, err
	}

	var promoted bool
	err = s.db.QueryRowContext(ctx, query, args...).Scan(&promoted)
	if errors.Is(err, sql.ErrNoRows) {
		return WalkInNone, nil
	}
	if err != nil {
		return WalkInNone, err
	}
	if promoted {
		return WalkInPromoted, nil
	}
	return WalkInQueued, nil
}

// Position returns a queued user's live FIFO spot and queue length.
func (s *WalkInsStore) Position(ctx context.Context, userID string) (position, length int, err error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query, args, err := bindHackathon(ctx, s.db, `
		SELECT pos, len FROM (
			SELECT user_id,
			       ROW_NUMBER() OVER (ORDER BY queued_at ASC, id ASC)::int AS pos,
			       COUNT(*) OVER ()::int AS len
			FROM walk_ins
			WHERE hackathon_id = @hackathon_id AND promoted_at IS NULL
		) ranked
		WHERE user_id = $1`, userID)
	if err != nil {
		return 0, 0, err
	}

	err = s.db.QueryRowContext(ctx, query, args...).Scan(&position, &length)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, 0, nil
	}
	return position, length, err
}

// Enqueue adds a user to the walk-in queue and makes their application
// waitlisted, an accepted one included: the caller only queues people who
// can't check in, such as an accepted hacker who never confirmed their RSVP.
// Returns (inserted, position, err).
// inserted=true on first enqueue; false on re-scan.
// position is the 1-indexed FIFO position at enqueue time (only valid when inserted=true).
func (s *WalkInsStore) Enqueue(ctx context.Context, userID string) (bool, int, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return false, 0, err
	}
	defer tx.Rollback()

	hid, err := hackathonID(ctx, tx)
	if err != nil {
		return false, 0, err
	}

	// 1. Insert walk_ins row; no-op on conflict (re-scan).
	res, err := tx.ExecContext(ctx, `
		INSERT INTO walk_ins (hackathon_id, user_id) VALUES ($2, $1)
		ON CONFLICT (hackathon_id, user_id) DO NOTHING`, userID, hid)
	if err != nil {
		return false, 0, err
	}
	affected, _ := res.RowsAffected()
	if affected == 0 {
		return false, 0, tx.Commit()
	}

	// 2. Upsert application to waitlisted.
	_, err = tx.ExecContext(ctx, `
		INSERT INTO applications (hackathon_id, user_id, status, submitted_at, responses)
		VALUES ($2, $1, 'waitlisted', NOW(), '{}')
		ON CONFLICT (hackathon_id, user_id) DO UPDATE
		SET status = 'waitlisted',
		    submitted_at = COALESCE(applications.submitted_at, EXCLUDED.submitted_at)
	`, userID, hid)
	if err != nil {
		return false, 0, err
	}

	// 3. Compute FIFO position for the queued email.
	var position int
	err = tx.QueryRowContext(ctx, `
		SELECT pos FROM (
			SELECT user_id,
			       ROW_NUMBER() OVER (ORDER BY queued_at ASC, id ASC)::int AS pos
			FROM walk_ins
			WHERE hackathon_id = $2 AND promoted_at IS NULL
		) ranked
		WHERE user_id = $1
	`, userID, hid).Scan(&position)
	if err != nil {
		return false, 0, err
	}

	return true, position, tx.Commit()
}

// PromoteNext promotes the next count un-promoted walk-ins in FIFO order.
// Returns the promoted users (ID and email) so the caller can send emails.
func (s *WalkInsStore) PromoteNext(ctx context.Context, count int, promotedBy string) ([]User, error) {
	ctx, cancel := context.WithTimeout(ctx, 2*QueryTimeoutDuration)
	defer cancel()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	hid, err := hackathonID(ctx, tx)
	if err != nil {
		return nil, err
	}

	// Select the next N un-promoted entries, SKIP LOCKED prevents double-promotion.
	rows, err := tx.QueryContext(ctx, `
		SELECT w.id, w.user_id, u.email
		FROM walk_ins w
		JOIN users u ON u.id = w.user_id
		WHERE w.hackathon_id = $2 AND w.promoted_at IS NULL
		ORDER BY w.queued_at ASC, w.id ASC
		LIMIT $1
		FOR UPDATE OF w SKIP LOCKED
	`, count, hid)
	if err != nil {
		return nil, err
	}

	type selectedRow struct {
		walkInID string
		userID   string
		email    string
	}
	var selected []selectedRow
	for rows.Next() {
		var r selectedRow
		if err := rows.Scan(&r.walkInID, &r.userID, &r.email); err != nil {
			rows.Close()
			return nil, err
		}
		selected = append(selected, r)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	if len(selected) == 0 {
		return []User{}, tx.Commit()
	}

	walkInIDs := make([]string, len(selected))
	userIDs := make([]string, len(selected))
	for i, r := range selected {
		walkInIDs[i] = r.walkInID
		userIDs[i] = r.userID
	}

	// Stamp promoted_at on all selected walk_ins rows.
	_, err = tx.ExecContext(ctx, `
		UPDATE walk_ins
		SET promoted_at = NOW(), promoted_by = $1
		WHERE id = ANY($2::uuid[])
	`, promotedBy, walkInIDs)
	if err != nil {
		return nil, err
	}

	// Flip application status to accepted, creating rows for any user without one.
	_, err = tx.ExecContext(ctx, `
		INSERT INTO applications (hackathon_id, user_id, status, submitted_at, responses)
		SELECT $2, uid, 'accepted', NOW(), '{}'
		FROM unnest($1::uuid[]) AS uid
		ON CONFLICT (hackathon_id, user_id) DO UPDATE
		SET status = 'accepted',
		    submitted_at = COALESCE(applications.submitted_at, EXCLUDED.submitted_at)
	`, userIDs, hid)
	if err != nil {
		return nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	promoted := make([]User, len(selected))
	for i, r := range selected {
		promoted[i] = User{ID: r.userID, Email: r.email}
	}
	return promoted, nil
}

// QueueDepth returns the pending (un-promoted) count and total count of walk-in entries.
func (s *WalkInsStore) QueueDepth(ctx context.Context) (int, int, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query, args, err := bindHackathon(ctx, s.db, `
		SELECT
			COUNT(*) FILTER (WHERE promoted_at IS NULL),
			COUNT(*)
		FROM walk_ins
		WHERE hackathon_id = @hackathon_id
	`)
	if err != nil {
		return 0, 0, err
	}

	var pending, total int
	err = s.db.QueryRowContext(ctx, query, args...).Scan(&pending, &total)
	if err != nil {
		return 0, 0, err
	}
	return pending, total, nil
}

// List returns all un-promoted walk-in entries ordered by arrival time, with live positions.
func (s *WalkInsStore) List(ctx context.Context) ([]WalkIn, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query, args, err := bindHackathon(ctx, s.db, `
		SELECT
			w.id, w.user_id, w.queued_at, w.promoted_at, w.promoted_by,
			u.email,
			ROW_NUMBER() OVER (ORDER BY w.queued_at ASC, w.id ASC)::int AS position
		FROM walk_ins w
		JOIN users u ON u.id = w.user_id
		WHERE w.hackathon_id = @hackathon_id AND w.promoted_at IS NULL
		ORDER BY w.queued_at ASC, w.id ASC
	`)
	if err != nil {
		return nil, err
	}

	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var result []WalkIn
	for rows.Next() {
		var w WalkIn
		if err := rows.Scan(
			&w.ID, &w.UserID, &w.QueuedAt, &w.PromotedAt, &w.PromotedBy,
			&w.Email, &w.Position,
		); err != nil {
			return nil, err
		}
		result = append(result, w)
	}

	if result == nil {
		result = []WalkIn{}
	}

	return result, rows.Err()
}
