package store

import (
	"context"
	"database/sql"
	"errors"
)

// setHackathonRole records role for the user in ctx's hackathon: a
// hackathon_roles row for admin and sponsor, none for hacker. super_admin is
// global and never gets one. users.role is left to UpdateRole.
func setHackathonRole(ctx context.Context, tx *sql.Tx, userID string, role UserRole) error {
	hid, err := hackathonID(ctx, tx)
	if err != nil {
		return err
	}

	if role == RoleAdmin || role == RoleSponsor {
		_, err = tx.ExecContext(ctx, `
			INSERT INTO hackathon_roles (hackathon_id, user_id, role) VALUES ($1, $2, $3)
			ON CONFLICT (hackathon_id, user_id) DO UPDATE SET role = EXCLUDED.role
		`, hid, userID, role)
		return err
	}

	_, err = tx.ExecContext(ctx, `DELETE FROM hackathon_roles WHERE hackathon_id = $1 AND user_id = $2`, hid, userID)
	return err
}

// UpdateRole makes the user a super admin everywhere, or gives them role in
// ctx's hackathon (taking away super admin). users.role is then recomputed as
// the mirror every role check reads: super_admin, else their role in the
// current hackathon, else hacker.
func (s *UsersStore) UpdateRole(ctx context.Context, userID string, role UserRole) (*User, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var locked bool
	if err := tx.QueryRowContext(ctx, `SELECT true FROM users WHERE id = $1 FOR UPDATE`, userID).Scan(&locked); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}

	if role != RoleSuperAdmin {
		if err := setHackathonRole(ctx, tx, userID, role); err != nil {
			return nil, err
		}
	}

	query := `
		UPDATE users u
		SET role = CASE WHEN $2 THEN 'super_admin'::user_role ELSE COALESCE(
				(SELECT hr.role FROM hackathon_roles hr
				 JOIN hackathons h ON h.id = hr.hackathon_id AND h.is_current
				 WHERE hr.user_id = u.id),
				'hacker'::user_role)
			END,
			updated_at = NOW()
		WHERE u.id = $1
		RETURNING ` + userSelectCols

	var user User
	if err := scanUser(tx.QueryRowContext(ctx, query, userID, role == RoleSuperAdmin), &user); err != nil {
		return nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return &user, nil
}
