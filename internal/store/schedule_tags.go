package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

// ScheduleTag gives a schedule tag name a color from the portal's preset
// palette. Events reference tags by name in schedule.tags.
type ScheduleTag struct {
	ID           string    `json:"id"`
	Name         string    `json:"name"`
	Color        string    `json:"color"`
	DisplayOrder int       `json:"display_order"`
	CreatedAt    time.Time `json:"created_at"`
	UpdatedAt    time.Time `json:"updated_at"`
}

type ScheduleTagsStore struct {
	db *sql.DB
}

func (s *ScheduleTagsStore) List(ctx context.Context) ([]ScheduleTag, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	rows, err := scoped(s.db).QueryContext(ctx, `
		SELECT id, name, color, display_order, created_at, updated_at
		FROM schedule_tags
		WHERE hackathon_id = @hackathon_id
		ORDER BY display_order ASC, created_at ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var tags []ScheduleTag
	for rows.Next() {
		var tag ScheduleTag
		if err := rows.Scan(
			&tag.ID, &tag.Name, &tag.Color, &tag.DisplayOrder, &tag.CreatedAt, &tag.UpdatedAt,
		); err != nil {
			return nil, err
		}
		tags = append(tags, tag)
	}
	if tags == nil {
		tags = []ScheduleTag{}
	}
	return tags, rows.Err()
}

// Create appends the tag after the existing ones. A name already taken
// (case-insensitively) returns ErrConflict.
func (s *ScheduleTagsStore) Create(ctx context.Context, tag *ScheduleTag) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	err := scoped(s.db).QueryRowContext(ctx, `
		INSERT INTO schedule_tags (hackathon_id, name, color, display_order)
		VALUES (@hackathon_id, $1, $2, (SELECT COALESCE(MAX(display_order) + 1, 0) FROM schedule_tags WHERE hackathon_id = @hackathon_id))
		RETURNING id, display_order, created_at, updated_at
	`, tag.Name, tag.Color).Scan(&tag.ID, &tag.DisplayOrder, &tag.CreatedAt, &tag.UpdatedAt)
	if isUniqueViolation(err) {
		return ErrConflict
	}
	return err
}

// Update renames and recolors a tag. A rename is carried onto every event
// that uses the old name in the same transaction. Events are matched ignoring
// case, like the portal's colors and counts, since older events carry
// free-text tags.
func (s *ScheduleTagsStore) Update(ctx context.Context, tag *ScheduleTag) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var oldName string
	err = scoped(tx).QueryRowContext(ctx,
		`SELECT name FROM schedule_tags WHERE id = $1 AND hackathon_id = @hackathon_id FOR UPDATE`, tag.ID,
	).Scan(&oldName)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return err
	}

	err = tx.QueryRowContext(ctx, `
		UPDATE schedule_tags SET name = $1, color = $2
		WHERE id = $3
		RETURNING display_order, created_at, updated_at
	`, tag.Name, tag.Color, tag.ID).Scan(&tag.DisplayOrder, &tag.CreatedAt, &tag.UpdatedAt)
	if isUniqueViolation(err) {
		return ErrConflict
	}
	if err != nil {
		return err
	}

	if oldName != tag.Name {
		if _, err := scoped(tx).ExecContext(ctx, `
			UPDATE schedule SET tags = ARRAY(
				SELECT CASE WHEN lower(t) = lower($1) THEN $2 ELSE t END
				FROM unnest(tags) WITH ORDINALITY AS u(t, i) ORDER BY i
			)
			WHERE hackathon_id = @hackathon_id AND lower($1) = ANY(SELECT lower(t) FROM unnest(tags) t)
		`, oldName, tag.Name); err != nil {
			return err
		}
	}

	return tx.Commit()
}

// Delete removes a tag and strips it, in any case, from every event that
// used it.
func (s *ScheduleTagsStore) Delete(ctx context.Context, id string) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var name string
	err = scoped(tx).QueryRowContext(ctx,
		`DELETE FROM schedule_tags WHERE id = $1 AND hackathon_id = @hackathon_id RETURNING name`, id,
	).Scan(&name)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return err
	}

	if _, err := scoped(tx).ExecContext(ctx, `
		UPDATE schedule SET tags = ARRAY(
			SELECT t FROM unnest(tags) WITH ORDINALITY AS u(t, i)
			WHERE lower(t) <> lower($1) ORDER BY i
		)
		WHERE hackathon_id = @hackathon_id AND lower($1) = ANY(SELECT lower(t) FROM unnest(tags) t)
	`, name); err != nil {
		return err
	}

	return tx.Commit()
}
