package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

// ChatBlock bars one account from the hacker chat assistant until
// BlockedUntil, recorded when a question matched a prompt-injection phrase.
type ChatBlock struct {
	UserID string `json:"user_id"`
	// Email is filled by ListActive, for the super admin list.
	Email string `json:"email"`
	// Phrase is the blocklist entry the question matched.
	Phrase string `json:"phrase"`
	// Message is the question that tripped the block.
	Message      string    `json:"message"`
	BlockedUntil time.Time `json:"blocked_until"`
	CreatedAt    time.Time `json:"created_at"`
}

type ChatBlocksStore struct {
	db *sql.DB
}

// ActiveUntil returns when the user's block lifts, or ErrNotFound when they
// are not blocked.
func (s *ChatBlocksStore) ActiveUntil(ctx context.Context, userID string) (time.Time, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	var until time.Time
	err := s.db.QueryRowContext(ctx, `
		SELECT blocked_until
		FROM chat_blocks
		WHERE user_id = $1 AND blocked_until > now()
	`, userID).Scan(&until)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return time.Time{}, ErrNotFound
		}
		return time.Time{}, err
	}

	return until, nil
}

// Block bars the user until block.BlockedUntil, replacing any earlier block
// but never shortening one still in force. It fills CreatedAt and the
// BlockedUntil actually stored.
func (s *ChatBlocksStore) Block(ctx context.Context, block *ChatBlock) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		INSERT INTO chat_blocks (user_id, phrase, message, blocked_until)
		VALUES ($1, $2, $3, $4)
		ON CONFLICT (user_id) DO UPDATE
		SET phrase = EXCLUDED.phrase,
			message = EXCLUDED.message,
			blocked_until = GREATEST(chat_blocks.blocked_until, EXCLUDED.blocked_until),
			created_at = now()
		RETURNING blocked_until, created_at
	`

	return s.db.QueryRowContext(ctx, query, block.UserID, block.Phrase, block.Message, block.BlockedUntil).
		Scan(&block.BlockedUntil, &block.CreatedAt)
}

// ListActive returns the blocks still in force, latest to lift first.
func (s *ChatBlocksStore) ListActive(ctx context.Context) ([]ChatBlock, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		SELECT b.user_id, u.email, b.phrase, b.message, b.blocked_until, b.created_at
		FROM chat_blocks b
		JOIN users u ON u.id = b.user_id
		WHERE b.blocked_until > now()
		ORDER BY b.blocked_until DESC
	`

	rows, err := s.db.QueryContext(ctx, query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	blocks := []ChatBlock{}
	for rows.Next() {
		var block ChatBlock
		if err := rows.Scan(
			&block.UserID, &block.Email, &block.Phrase, &block.Message, &block.BlockedUntil, &block.CreatedAt,
		); err != nil {
			return nil, err
		}
		blocks = append(blocks, block)
	}

	return blocks, rows.Err()
}

// Unblock lifts the user's block, or returns ErrNotFound when none is in force.
func (s *ChatBlocksStore) Unblock(ctx context.Context, userID string) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	result, err := s.db.ExecContext(ctx, `
		DELETE FROM chat_blocks
		WHERE user_id = $1 AND blocked_until > now()
	`, userID)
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
