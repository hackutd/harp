package store

import (
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
)

type UserRole string

const (
	RoleHacker     UserRole = "hacker"
	RoleAdmin      UserRole = "admin"
	RoleSuperAdmin UserRole = "super_admin"
	// RoleSponsor is outside the hacker < admin < super_admin hierarchy.
	RoleSponsor UserRole = "sponsor"
)

type AuthMethod string

const (
	AuthMethodPasswordless AuthMethod = "passwordless"
	AuthMethodGoogle       AuthMethod = "google"
)

// Theme is the user's portal colour scheme. See DefaultTheme for the default.
type Theme string

const (
	ThemeLight Theme = "light"
	ThemeDark  Theme = "dark"
)

// DefaultTheme is the colour scheme a new user of role starts in. Sponsors get
// the light admin palette their portal is designed around; everyone else dark.
func DefaultTheme(role UserRole) Theme {
	if role == RoleSponsor {
		return ThemeLight
	}
	return ThemeDark
}

type User struct {
	ID                string     `json:"id"`
	SuperTokensUserID string     `json:"supertokens_user_id" validate:"required"`
	Email             string     `json:"email" validate:"required,email"`
	Role              UserRole   `json:"role" validate:"required,oneof=hacker admin super_admin sponsor"`
	AuthMethod        AuthMethod `json:"auth_method" validate:"required,oneof=passwordless google"`
	ProfilePictureURL *string    `json:"profile_picture_url,omitempty"`
	// PhotoPath is an uploaded profile photo, which wins over the Google
	// picture wherever the user is shown.
	PhotoPath *string `json:"-"`
	Theme     Theme   `json:"theme"`
	// NotificationsSeenAt is when the user last opened their notifications;
	// anything sent after it shows as unseen.
	NotificationsSeenAt *time.Time `json:"-"`
	CreatedAt           time.Time  `json:"created_at"`
	UpdatedAt           time.Time  `json:"updated_at"`
}

type UsersStore struct {
	db *sql.DB
}

// userSelectCols is the standard column list for loading a full User.
const userSelectCols = `id, supertokens_user_id, email, role, auth_method, profile_picture_url, photo_path, theme, notifications_seen_at, created_at, updated_at`

// scanUser scans a row selected with userSelectCols into a User.
func scanUser(row interface{ Scan(dest ...any) error }, user *User) error {
	return row.Scan(
		&user.ID,
		&user.SuperTokensUserID,
		&user.Email,
		&user.Role,
		&user.AuthMethod,
		&user.ProfilePictureURL,
		&user.PhotoPath,
		&user.Theme,
		&user.NotificationsSeenAt,
		&user.CreatedAt,
		&user.UpdatedAt,
	)
}

func (s *UsersStore) GetBySuperTokensID(ctx context.Context, supertokensUserID string) (*User, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `SELECT ` + userSelectCols + ` FROM users WHERE supertokens_user_id = $1`

	var user User
	err := scanUser(s.db.QueryRowContext(ctx, query, supertokensUserID), &user)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}

	return &user, nil
}

func (s *UsersStore) GetByID(ctx context.Context, id string) (*User, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `SELECT ` + userSelectCols + ` FROM users WHERE id = $1`

	var user User
	err := scanUser(s.db.QueryRowContext(ctx, query, id), &user)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}

	return &user, nil
}

func (s *UsersStore) Create(ctx context.Context, user *User) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	// A referral code recorded at sign-in (see RecordPending) is claimed here,
	// in the same statement, so it is consumed exactly when the user is born.
	// A conflicting email fails the whole statement and leaves it pending.
	// An expired code is deleted without crediting anyone.
	query := `
		WITH claimed AS (
			DELETE FROM pending_referrals WHERE email = $2
			RETURNING referral_id, created_at
		)
		INSERT INTO users (supertokens_user_id, email, role, auth_method, profile_picture_url, theme, referral_id)
		VALUES ($1, $2, $3, $4, $5, $6, (SELECT referral_id FROM claimed WHERE created_at > $7))
		RETURNING id, theme, created_at, updated_at
	`

	theme := user.Theme
	if theme == "" {
		theme = DefaultTheme(user.Role)
	}

	err = tx.QueryRowContext(
		ctx,
		query,
		user.SuperTokensUserID,
		user.Email,
		user.Role,
		user.AuthMethod,
		user.ProfilePictureURL,
		theme,
		time.Now().Add(-pendingReferralTTL),
	).Scan(&user.ID, &user.Theme, &user.CreatedAt, &user.UpdatedAt)

	if err != nil {
		if strings.Contains(err.Error(), "users_email_key") {
			return ErrConflict
		}
		return err
	}

	// An admin or sponsor holds that role in the current hackathon only.
	if user.Role == RoleAdmin || user.Role == RoleSponsor {
		if err := setHackathonRole(ctx, tx, user.ID, user.Role); err != nil {
			return err
		}
	}

	// If the newly-created user is a super_admin, ensure an entry
	// exists in the `review_assignment_toggle` settings JSONB array with
	// enabled=true. Admins are always assigned reviews and don't need a toggle entry.
	if user.Role == RoleSuperAdmin {
		defaultEnabled := true

		value, err := readSetting(ctx, tx, SettingsKeyReviewAssignmentToggle, true)

		var entries []ReviewAssignmentEntry
		if err != nil {
			if !errors.Is(err, sql.ErrNoRows) {
				return err
			}
			// no settings row yet; create with this admin/super_admin
			entries = []ReviewAssignmentEntry{{ID: user.ID, Enabled: defaultEnabled}}
		} else {
			parsed, parseErr := parseReviewAssignmentEntries(value)
			if parseErr != nil {
				entries = []ReviewAssignmentEntry{}
			} else {
				entries = parsed
			}

			// Ensure entry exists
			found := false
			for _, e := range entries {
				if e.ID == user.ID {
					found = true
					break
				}
			}
			if !found {
				entries = append(entries, ReviewAssignmentEntry{ID: user.ID, Enabled: defaultEnabled})
			}
		}

		jsonValue, err := json.Marshal(entries)
		if err != nil {
			return err
		}

		if err := writeSetting(ctx, tx, SettingsKeyReviewAssignmentToggle, string(jsonValue)); err != nil {
			return err
		}
	}

	return tx.Commit()
}

func (s *UsersStore) GetByEmail(ctx context.Context, email string) (*User, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `SELECT ` + userSelectCols + ` FROM users WHERE email = $1`

	var user User
	err := scanUser(s.db.QueryRowContext(ctx, query, email), &user)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}

	return &user, nil
}

// UserListItem is a lightweight user view for search results
type UserListItem struct {
	ID                string    `json:"id"`
	Email             string    `json:"email"`
	Role              UserRole  `json:"role"`
	FirstName         *string   `json:"first_name"`
	LastName          *string   `json:"last_name"`
	ProfilePictureURL *string   `json:"profile_picture_url,omitempty"`
	CreatedAt         time.Time `json:"created_at"`
	// AuthMethod is only filled by ListUsers (the super admin users table).
	AuthMethod AuthMethod `json:"auth_method,omitempty"`
}

// UserSearchResult contains paginated user search results
type UserSearchResult struct {
	Users      []UserListItem `json:"users"`
	TotalCount int            `json:"total_count"`
}

func (s *UsersStore) Search(ctx context.Context, query string, limit int, offset int) (*UserSearchResult, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	if limit <= 0 {
		limit = 20
	}
	if limit > 100 {
		limit = 100
	}
	if offset < 0 {
		offset = 0
	}

	hid, err := hackathonID(ctx, s.db)
	if err != nil {
		return nil, err
	}

	countQuery := `
		SELECT COUNT(*)
		FROM users u
		LEFT JOIN applications a ON a.user_id = u.id AND a.hackathon_id = $2
		WHERE u.email ILIKE '%' || $1 || '%'
		   OR a.responses->>'first_name' ILIKE '%' || $1 || '%'
		   OR a.responses->>'last_name' ILIKE '%' || $1 || '%'
	`

	var totalCount int
	if err := s.db.QueryRowContext(ctx, countQuery, query, hid).Scan(&totalCount); err != nil {
		return nil, err
	}

	searchQuery := `
		SELECT u.id, u.email, u.role, a.responses->>'first_name', a.responses->>'last_name', u.profile_picture_url, u.created_at
		FROM users u
		LEFT JOIN applications a ON a.user_id = u.id AND a.hackathon_id = $4
		WHERE u.email ILIKE '%' || $1 || '%'
		   OR a.responses->>'first_name' ILIKE '%' || $1 || '%'
		   OR a.responses->>'last_name' ILIKE '%' || $1 || '%'
		ORDER BY u.created_at DESC
		LIMIT $2 OFFSET $3
	`

	rows, err := s.db.QueryContext(ctx, searchQuery, query, limit, offset, hid)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	users := make([]UserListItem, 0, limit)
	for rows.Next() {
		var u UserListItem
		if err := rows.Scan(&u.ID, &u.Email, &u.Role, &u.FirstName, &u.LastName, &u.ProfilePictureURL, &u.CreatedAt); err != nil {
			return nil, err
		}
		users = append(users, u)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	return &UserSearchResult{Users: users, TotalCount: totalCount}, nil
}

// ListByEmailOrDomain returns the accounts a sponsor access entry would admit:
// the one with exactly that email, or every account whose email is on that
// domain. Exactly one of email and domain is set. TotalCount is the full
// match count, so a domain that overlaps the applicant pool is obvious even
// when only the first limit rows come back.
func (s *UsersStore) ListByEmailOrDomain(ctx context.Context, email, domain string, limit int) (*UserSearchResult, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	if limit <= 0 {
		limit = 20
	}

	query := `
		SELECT u.id, u.email, u.role, a.responses->>'first_name', a.responses->>'last_name', u.profile_picture_url, u.created_at,
		       COUNT(*) OVER()
		FROM users u
		LEFT JOIN applications a ON a.user_id = u.id AND a.hackathon_id = @hackathon_id
		WHERE ($1 <> '' AND u.email = $1::citext)
		   OR ($2 <> '' AND split_part(u.email, '@', 2)::citext = $2::citext)
		ORDER BY u.email
		LIMIT $3
	`
	query, args, err := bindHackathon(ctx, s.db, query, email, domain, limit)
	if err != nil {
		return nil, err
	}

	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	result := &UserSearchResult{Users: []UserListItem{}}
	for rows.Next() {
		var u UserListItem
		if err := rows.Scan(&u.ID, &u.Email, &u.Role, &u.FirstName, &u.LastName, &u.ProfilePictureURL, &u.CreatedAt, &result.TotalCount); err != nil {
			return nil, err
		}
		result.Users = append(result.Users, u)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	return result, nil
}

// UpdateSuperTokensID points an existing user row at a different SuperTokens
// user. Only used when ENV=staging, where the database
// is a branch of prod but the SuperTokens core is not, so every returning user
// signs in with a SuperTokens ID the row has never seen.
func (s *UsersStore) UpdateSuperTokensID(ctx context.Context, userID string, supertokensUserID string) (*User, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		UPDATE users
		SET supertokens_user_id = $2, updated_at = NOW()
		WHERE id = $1
		RETURNING ` + userSelectCols

	var user User
	err := scanUser(s.db.QueryRowContext(ctx, query, userID, supertokensUserID), &user)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}

	return &user, nil
}

// SetPhoto stores (or, with nil, clears) the user's uploaded profile photo and
// returns the path it replaced so the caller can delete that object.
func (s *UsersStore) SetPhoto(ctx context.Context, userID string, photoPath *string) (*string, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	var previous *string
	err := s.db.QueryRowContext(ctx, `
		WITH old AS (SELECT photo_path FROM users WHERE id = $1 FOR UPDATE)
		UPDATE users SET photo_path = $2, updated_at = NOW()
		WHERE id = $1
		RETURNING (SELECT photo_path FROM old)`,
		userID, photoPath,
	).Scan(&previous)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return previous, err
}

func (s *UsersStore) UpdateProfilePicture(ctx context.Context, supertokensUserID string, pictureURL *string) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		UPDATE users
		SET profile_picture_url = $1, updated_at = NOW()
		WHERE supertokens_user_id = $2
	`

	result, err := s.db.ExecContext(ctx, query, pictureURL, supertokensUserID)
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

// UpdateTheme stores the user's portal colour scheme.
func (s *UsersStore) UpdateTheme(ctx context.Context, userID string, theme Theme) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		UPDATE users
		SET theme = $2, updated_at = NOW()
		WHERE id = $1
	`

	result, err := s.db.ExecContext(ctx, query, userID, theme)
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

// MarkNotificationsSeen records that the user has just viewed their notifications.
func (s *UsersStore) MarkNotificationsSeen(ctx context.Context, userID string) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	result, err := s.db.ExecContext(ctx, `UPDATE users SET notifications_seen_at = NOW() WHERE id = $1`, userID)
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

// DeletedUserPaths holds the storage objects a user deletion orphaned, by kind,
// so the caller can delete them once the rows pointing at them are gone.
type DeletedUserPaths struct {
	Resumes        []string
	TravelReceipts []string
	// Photos are the user's own and, if they were the last on their team, the
	// team's.
	Photos []string
}

// Delete permanently removes a user and everything belonging to them, returning
// the uploaded files the caller should delete from object storage.
//
// Most of the work is done by foreign keys: applications, application_reviews,
// scans performed on the user, push_subscriptions, and walk_ins all cascade, and
// the trg_update_vote_counts trigger fires on the cascaded review rows so each
// application's denormalized vote counters correct themselves. Do not adjust
// those counters here or they will be double-counted. Scans the user performed
// and notifications they scheduled survive with a NULL attribution column.
//
// What foreign keys do not cover, and this method does: uploaded objects, the
// review_assignment_toggle settings entry, and the scan_stats counter cache.
func (s *UsersStore) Delete(ctx context.Context, userID string) (*DeletedUserPaths, error) {
	// Multi-table with cascades and a counter rebuild; bulk-operation timeout.
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration*2)
	defer cancel()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	// Collect the object keys before the cascade takes the rows pointing at
	// them. Stored paths are used verbatim so both the current
	// hackathons/{slug}/resumes/... layout and the legacy resumes/... one work.
	// The account takes its application from every hackathon with it.
	paths := &DeletedUserPaths{}
	appRows, err := tx.QueryContext(ctx,
		`SELECT resume_path, travel_receipt_paths FROM applications WHERE user_id = $1`,
		userID,
	)
	if err != nil {
		return nil, err
	}
	defer appRows.Close()
	for appRows.Next() {
		var resumePath *string
		var receiptPaths StringArray
		if err := appRows.Scan(&resumePath, &receiptPaths); err != nil {
			return nil, err
		}
		if resumePath != nil && *resumePath != "" {
			paths.Resumes = append(paths.Resumes, *resumePath)
		}
		for _, path := range receiptPaths {
			if path != "" {
				paths.TravelReceipts = append(paths.TravelReceipts, path)
			}
		}
	}
	if err := appRows.Err(); err != nil {
		return nil, err
	}
	appRows.Close()

	var photoPath *string
	if err := tx.QueryRowContext(ctx,
		`SELECT photo_path FROM users WHERE id = $1`, userID,
	).Scan(&photoPath); err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	if photoPath != nil && *photoPath != "" {
		paths.Photos = append(paths.Photos, *photoPath)
	}

	if err := removeReviewAssignmentEntry(ctx, tx, userID); err != nil {
		return nil, err
	}

	// Leave the team the way leaving by hand does, so a team this empties
	// goes too rather than lingering with its name and live invites.
	teamPhoto, err := leaveTeam(ctx, tx, userID)
	if err != nil {
		return nil, err
	}
	if teamPhoto != nil && *teamPhoto != "" {
		paths.Photos = append(paths.Photos, *teamPhoto)
	}

	result, err := tx.ExecContext(ctx, `DELETE FROM users WHERE id = $1`, userID)
	if err != nil {
		return nil, err
	}

	rows, err := result.RowsAffected()
	if err != nil {
		return nil, err
	}
	if rows == 0 {
		return nil, ErrNotFound
	}

	// The user's own scans were just cascaded away and insertCountedScan only
	// ever counts up, so the cache has to be rebuilt from the table.
	if _, err := rebalanceScanStats(ctx, tx); err != nil {
		return nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	return paths, nil
}

func (s *UsersStore) GetByRole(ctx context.Context, role UserRole) ([]User, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		SELECT ` + userSelectCols + `
		FROM users
		WHERE role = $1
		ORDER BY created_at DESC
	`

	rows, err := s.db.QueryContext(ctx, query, role)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	users := make([]User, 0)
	for rows.Next() {
		var user User
		if err := scanUser(rows, &user); err != nil {
			return nil, err
		}
		users = append(users, user)
	}

	if err := rows.Err(); err != nil {
		return nil, err
	}

	return users, nil
}

// UserCursor represents pagination cursor for user listing
type UserCursor struct {
	CreatedAt time.Time `json:"c"`
	ID        string    `json:"i"`
}

func EncodeUserCursor(createdAt time.Time, id string) string {
	cursor := UserCursor{CreatedAt: createdAt, ID: id}
	data, _ := json.Marshal(cursor)
	return base64.URLEncoding.EncodeToString(data)
}

func DecodeUserCursor(encoded string) (*UserCursor, error) {
	data, err := base64.URLEncoding.DecodeString(encoded)
	if err != nil {
		return nil, fmt.Errorf("invalid cursor encoding")
	}
	var cursor UserCursor
	if err := json.Unmarshal(data, &cursor); err != nil {
		return nil, fmt.Errorf("invalid cursor format")
	}
	if cursor.ID == "" || cursor.CreatedAt.IsZero() {
		return nil, fmt.Errorf("invalid cursor: missing fields")
	}
	return &cursor, nil
}

// UserListFilters for cursor-paginated user listing
type UserListFilters struct {
	Roles  []UserRole
	Search string
}

// UserListResult contains cursor-paginated user results
type UserListResult struct {
	Users      []UserListItem `json:"users"`
	NextCursor *string        `json:"next_cursor,omitempty"`
	PrevCursor *string        `json:"prev_cursor,omitempty"`
	HasMore    bool           `json:"has_more"`
}

func (s *UsersStore) ListUsers(ctx context.Context, filters UserListFilters, cursor *UserCursor, direction PaginationDirection, limit int) (*UserListResult, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	var conditions []string
	var args []any
	paramIdx := 1

	if filters.Search != "" {
		searchParam := "%" + filters.Search + "%"
		conditions = append(conditions, fmt.Sprintf(
			"(u.email ILIKE $%d OR a.responses->>'first_name' ILIKE $%d OR a.responses->>'last_name' ILIKE $%d)",
			paramIdx, paramIdx, paramIdx,
		))
		args = append(args, searchParam)
		paramIdx++
	}

	if len(filters.Roles) > 0 {
		placeholders := make([]string, len(filters.Roles))
		for i, r := range filters.Roles {
			placeholders[i] = fmt.Sprintf("$%d", paramIdx)
			args = append(args, string(r))
			paramIdx++
		}
		conditions = append(conditions, "u.role IN ("+strings.Join(placeholders, ", ")+")")
	}

	if cursor != nil {
		if direction == DirectionBackward {
			conditions = append(conditions, fmt.Sprintf(
				"(u.created_at, u.id) > ($%d, $%d::uuid)",
				paramIdx, paramIdx+1,
			))
		} else {
			conditions = append(conditions, fmt.Sprintf(
				"(u.created_at, u.id) < ($%d, $%d::uuid)",
				paramIdx, paramIdx+1,
			))
		}
		args = append(args, cursor.CreatedAt, cursor.ID)
		paramIdx += 2
	}

	whereClause := ""
	if len(conditions) > 0 {
		whereClause = "WHERE " + strings.Join(conditions, " AND ")
	}

	orderDir := "DESC"
	if direction == DirectionBackward {
		orderDir = "ASC"
	}

	query := fmt.Sprintf(`
		SELECT u.id, u.email, u.role, a.responses->>'first_name', a.responses->>'last_name', u.profile_picture_url, u.created_at, u.auth_method
		FROM users u
		LEFT JOIN applications a ON a.user_id = u.id AND a.hackathon_id = @hackathon_id
		%s
		ORDER BY u.created_at %s, u.id %s
		LIMIT $%d
	`, whereClause, orderDir, orderDir, paramIdx)

	args = append(args, limit+1)
	query, args, err := bindHackathon(ctx, s.db, query, args...)
	if err != nil {
		return nil, err
	}

	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := make([]UserListItem, 0, limit+1)
	for rows.Next() {
		var u UserListItem
		if err := rows.Scan(&u.ID, &u.Email, &u.Role, &u.FirstName, &u.LastName, &u.ProfilePictureURL, &u.CreatedAt, &u.AuthMethod); err != nil {
			return nil, err
		}
		items = append(items, u)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	hasMore := len(items) > limit
	if hasMore {
		items = items[:limit]
	}

	if direction == DirectionBackward {
		for i, j := 0, len(items)-1; i < j; i, j = i+1, j-1 {
			items[i], items[j] = items[j], items[i]
		}
	}

	result := &UserListResult{
		Users:   items,
		HasMore: hasMore,
	}

	if len(items) > 0 {
		if direction == DirectionBackward {
			lastItem := items[len(items)-1]
			nc := EncodeUserCursor(lastItem.CreatedAt, lastItem.ID)
			result.NextCursor = &nc

			if hasMore {
				firstItem := items[0]
				pc := EncodeUserCursor(firstItem.CreatedAt, firstItem.ID)
				result.PrevCursor = &pc
			}
		} else {
			if hasMore {
				lastItem := items[len(items)-1]
				nc := EncodeUserCursor(lastItem.CreatedAt, lastItem.ID)
				result.NextCursor = &nc
			}

			if cursor != nil {
				firstItem := items[0]
				pc := EncodeUserCursor(firstItem.CreatedAt, firstItem.ID)
				result.PrevCursor = &pc
			}
		}
	}

	return result, nil
}
