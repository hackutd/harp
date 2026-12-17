package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

// ChatFact is one line of the hacker chat assistant's knowledge base, written
// by a super admin, e.g. "RSVPs close on October 20 at 11:59 PM".
type ChatFact struct {
	ID           string    `json:"id"`
	Text         string    `json:"text"`
	DisplayOrder int       `json:"display_order"`
	CreatedAt    time.Time `json:"created_at"`
	UpdatedAt    time.Time `json:"updated_at"`
}

type ChatFactsStore struct {
	db *sql.DB
}

func (s *ChatFactsStore) List(ctx context.Context) ([]ChatFact, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		SELECT id, text, display_order, created_at, updated_at
		FROM chat_facts
		WHERE hackathon_id = @hackathon_id
		ORDER BY display_order ASC, created_at ASC
	`

	rows, err := scoped(s.db).QueryContext(ctx, query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	facts := []ChatFact{}
	for rows.Next() {
		var fact ChatFact
		if err := rows.Scan(
			&fact.ID, &fact.Text, &fact.DisplayOrder, &fact.CreatedAt, &fact.UpdatedAt,
		); err != nil {
			return nil, err
		}
		facts = append(facts, fact)
	}

	return facts, rows.Err()
}

func (s *ChatFactsStore) Create(ctx context.Context, fact *ChatFact) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		INSERT INTO chat_facts (hackathon_id, text, display_order)
		VALUES (@hackathon_id, $1, $2)
		RETURNING id, created_at, updated_at
	`

	return scoped(s.db).QueryRowContext(ctx, query, fact.Text, fact.DisplayOrder).
		Scan(&fact.ID, &fact.CreatedAt, &fact.UpdatedAt)
}

func (s *ChatFactsStore) Update(ctx context.Context, fact *ChatFact) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		UPDATE chat_facts
		SET text = $1, display_order = $2
		WHERE id = $3 AND hackathon_id = @hackathon_id
		RETURNING created_at, updated_at
	`

	err := scoped(s.db).QueryRowContext(ctx, query, fact.Text, fact.DisplayOrder, fact.ID).
		Scan(&fact.CreatedAt, &fact.UpdatedAt)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		}
		return err
	}

	return nil
}

func (s *ChatFactsStore) Delete(ctx context.Context, id string) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	result, err := scoped(s.db).ExecContext(ctx, `DELETE FROM chat_facts WHERE id = $1 AND hackathon_id = @hackathon_id`, id)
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
