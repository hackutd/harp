package store

import (
	"context"
	"database/sql"
	"time"
)

// UserNotification is addressed to one user, unlike the role-wide
// ScheduledNotification. The feed shows both.
type UserNotification struct {
	ID        string    `json:"id"`
	UserID    string    `json:"user_id"`
	Title     string    `json:"title"`
	Body      string    `json:"body"`
	URL       *string   `json:"url"`
	CreatedAt time.Time `json:"created_at"`
}

type UserNotificationsStore struct {
	db *sql.DB
}

func (s *UserNotificationsStore) Create(ctx context.Context, n *UserNotification) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	return scoped(s.db).QueryRowContext(ctx, `
		INSERT INTO user_notifications (hackathon_id, user_id, title, body, url) VALUES (@hackathon_id, $1, $2, $3, $4)
		RETURNING id, created_at
	`, n.UserID, n.Title, n.Body, n.URL).Scan(&n.ID, &n.CreatedAt)
}

// ListForUser returns userID's notifications in this hackathon, newest first.
func (s *UserNotificationsStore) ListForUser(ctx context.Context, userID string, limit int) ([]UserNotification, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	rows, err := scoped(s.db).QueryContext(ctx, `
		SELECT id, user_id, title, body, url, created_at
		FROM user_notifications WHERE user_id = $1 AND hackathon_id = @hackathon_id
		ORDER BY created_at DESC LIMIT $2
	`, userID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	notifications := []UserNotification{}
	for rows.Next() {
		var n UserNotification
		if err := rows.Scan(&n.ID, &n.UserID, &n.Title, &n.Body, &n.URL, &n.CreatedAt); err != nil {
			return nil, err
		}
		notifications = append(notifications, n)
	}
	return notifications, rows.Err()
}
