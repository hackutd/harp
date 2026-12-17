package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

// ChatStarter is a starter question shown when the hacker chat opens, with
// the fixed answer a super admin wrote for it.
type ChatStarter struct {
	ID           string    `json:"id"`
	Question     string    `json:"question"`
	Answer       string    `json:"answer"`
	DisplayOrder int       `json:"display_order"`
	CreatedAt    time.Time `json:"created_at"`
	UpdatedAt    time.Time `json:"updated_at"`
}

type ChatStartersStore struct {
	db *sql.DB
}

func (s *ChatStartersStore) List(ctx context.Context) ([]ChatStarter, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		SELECT id, question, answer, display_order, created_at, updated_at
		FROM chat_starters
		WHERE hackathon_id = @hackathon_id
		ORDER BY display_order ASC, created_at ASC
	`

	rows, err := scoped(s.db).QueryContext(ctx, query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	starters := []ChatStarter{}
	for rows.Next() {
		var starter ChatStarter
		if err := rows.Scan(
			&starter.ID, &starter.Question, &starter.Answer, &starter.DisplayOrder,
			&starter.CreatedAt, &starter.UpdatedAt,
		); err != nil {
			return nil, err
		}
		starters = append(starters, starter)
	}

	return starters, rows.Err()
}

// Create adds a starter unless there are already max of them, in which case
// it returns ErrConflict.
func (s *ChatStartersStore) Create(ctx context.Context, starter *ChatStarter, max int) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		INSERT INTO chat_starters (hackathon_id, question, answer, display_order)
		SELECT @hackathon_id, $1, $2, $3
		WHERE (SELECT count(*) FROM chat_starters WHERE hackathon_id = @hackathon_id) < $4
		RETURNING id, created_at, updated_at
	`

	err := scoped(s.db).QueryRowContext(ctx, query, starter.Question, starter.Answer, starter.DisplayOrder, max).
		Scan(&starter.ID, &starter.CreatedAt, &starter.UpdatedAt)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrConflict
		}
		return err
	}

	return nil
}

func (s *ChatStartersStore) Update(ctx context.Context, starter *ChatStarter) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		UPDATE chat_starters
		SET question = $1, answer = $2, display_order = $3
		WHERE id = $4 AND hackathon_id = @hackathon_id
		RETURNING created_at, updated_at
	`

	err := scoped(s.db).QueryRowContext(ctx, query, starter.Question, starter.Answer, starter.DisplayOrder, starter.ID).
		Scan(&starter.CreatedAt, &starter.UpdatedAt)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		}
		return err
	}

	return nil
}

func (s *ChatStartersStore) Delete(ctx context.Context, id string) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	result, err := scoped(s.db).ExecContext(ctx, `DELETE FROM chat_starters WHERE id = $1 AND hackathon_id = @hackathon_id`, id)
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
