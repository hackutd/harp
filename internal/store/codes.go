package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
)

// Sponsor code refusals, each worded for whoever hit it.
var (
	ErrCodesExhausted     = errors.New("all codes have been claimed")
	ErrCodeAlreadyHeld    = errors.New("this already has a code")
	ErrCodeRequestPending = errors.New("a request is already waiting on the organizers")
	ErrCodeRequestState   = errors.New("this request has already been decided; refresh to see it")
	ErrCodePoolInUse      = errors.New("codes from this pool have been handed out; it can't be deleted")
	ErrCodePoolOwnerFixed = errors.New("codes from this pool have been handed out; it can't switch between one per hacker and one per team")
)

type CodeRequestStatus string

const (
	CodeRequestPending  CodeRequestStatus = "pending"
	CodeRequestApproved CodeRequestStatus = "approved"
	CodeRequestRejected CodeRequestStatus = "rejected"
)

// ValidCodeRequestFilter reports whether filter is a status tab or "all".
func ValidCodeRequestFilter(filter string) bool {
	switch CodeRequestStatus(filter) {
	case CodeRequestPending, CodeRequestApproved, CodeRequestRejected:
		return true
	}
	return filter == "all"
}

// CodePool is a sponsor's codes and how they're given out.
type CodePool struct {
	SponsorID   string `json:"sponsor_id"`
	SponsorName string `json:"sponsor_name"`
	// SponsorHasLogo and SponsorUpdatedAt build the logo link.
	SponsorHasLogo   bool      `json:"-"`
	SponsorUpdatedAt time.Time `json:"-"`
	// PerTeam gives one code per team rather than per hacker.
	PerTeam bool `json:"per_team"`
	// NeedsApproval sends a request form to the organizers first.
	NeedsApproval bool                     `json:"needs_approval"`
	Title         string                   `json:"title"`
	Description   string                   `json:"description"`
	LinkURL       string                   `json:"link_url"`
	RequestSchema []ApplicationSchemaField `json:"request_schema"`
	Total         int                      `json:"total"`
	Claimed       int                      `json:"claimed"`
	CreatedAt     time.Time                `json:"created_at"`
	UpdatedAt     time.Time                `json:"updated_at"`
}

// CodeOwner is who a code goes to: the hacker, or their team for a per-team
// pool.
type CodeOwner struct {
	UserID *string
	TeamID *string
}

type CodeRequest struct {
	ID          string            `json:"id"`
	SponsorID   string            `json:"sponsor_id"`
	SponsorName string            `json:"sponsor_name"`
	TeamID      *string           `json:"team_id"`
	TeamName    *string           `json:"team_name"`
	RequesterID *string           `json:"requester_id"`
	Status      CodeRequestStatus `json:"status"`
	Responses   json.RawMessage   `json:"responses" swaggertype:"object"`
	Note        string            `json:"note"`
	// DecidedByEmail is shown to organizers only.
	DecidedByEmail *string    `json:"decided_by_email,omitempty"`
	DecidedAt      *time.Time `json:"decided_at"`
	// Code is the code it was given; only super admins see it.
	Code      *string   `json:"code,omitempty"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
	// Members are who was on the team when it was sent.
	Members []HardwareRequestMember `json:"members"`
	// RepeatEmails are members who were on another request to the same
	// sponsor, alone or on a team: organizers are warned, never blocked.
	RepeatEmails []string `json:"repeat_emails"`
}

// CodeRequestCounts is how many requests each status tab holds.
type CodeRequestCounts struct {
	Pending  int `json:"pending"`
	Approved int `json:"approved"`
	Rejected int `json:"rejected"`
}

type CodesStore struct {
	db *sql.DB
}

func isForeignKeyViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23503"
}

// rowsAffectedOrNotFound turns an UPDATE or DELETE that touched nothing into
// ErrNotFound.
func rowsAffectedOrNotFound(res sql.Result, err error) error {
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

const codePoolSelect = `
	SELECT p.sponsor_id, s.name, s.logo_data <> '', s.updated_at,
	       p.per_team, p.needs_approval, p.title, p.description, p.link_url, p.request_schema,
	       (SELECT COUNT(*) FROM sponsor_codes c WHERE c.sponsor_id = p.sponsor_id),
	       (SELECT COUNT(*) FROM sponsor_codes c WHERE c.sponsor_id = p.sponsor_id AND c.claimed_at IS NOT NULL),
	       p.created_at, p.updated_at
	FROM code_pools p
	JOIN sponsors s ON s.id = p.sponsor_id AND s.hackathon_id = @hackathon_id`

// hackathonSponsorIDs is this hackathon's sponsors, for matching a pool's or
// request's sponsor_id. Pools and requests follow their sponsor's hackathon.
const hackathonSponsorIDs = `(SELECT id FROM sponsors WHERE hackathon_id = @hackathon_id)`

func (s *CodesStore) queryPools(ctx context.Context, tail string, args ...any) ([]CodePool, error) {
	rows, err := scoped(s.db).QueryContext(ctx, codePoolSelect+tail, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	pools := []CodePool{}
	for rows.Next() {
		var p CodePool
		var schema []byte
		if err := rows.Scan(&p.SponsorID, &p.SponsorName, &p.SponsorHasLogo, &p.SponsorUpdatedAt,
			&p.PerTeam, &p.NeedsApproval, &p.Title, &p.Description, &p.LinkURL, &schema,
			&p.Total, &p.Claimed, &p.CreatedAt, &p.UpdatedAt); err != nil {
			return nil, err
		}
		if err := json.Unmarshal(schema, &p.RequestSchema); err != nil {
			return nil, err
		}
		pools = append(pools, p)
	}
	return pools, rows.Err()
}

// ListPools returns every pool, in the sponsor wall's order.
func (s *CodesStore) ListPools(ctx context.Context) ([]CodePool, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	return s.queryPools(ctx, ` ORDER BY s.display_order, lower(s.name)`)
}

func (s *CodesStore) GetPool(ctx context.Context, sponsorID string) (*CodePool, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	pools, err := s.queryPools(ctx, ` WHERE p.sponsor_id = $1`, sponsorID)
	if err != nil {
		return nil, err
	}
	if len(pools) == 0 {
		return nil, ErrNotFound
	}
	return &pools[0], nil
}

// CreatePool gives a sponsor a pool. ErrConflict if it has one, ErrNotFound
// if the sponsor isn't one of this hackathon's.
func (s *CodesStore) CreatePool(ctx context.Context, p *CodePool) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	res, err := scoped(s.db).ExecContext(ctx, `
		INSERT INTO code_pools (sponsor_id, per_team, needs_approval, title, description, link_url)
		SELECT id, $2, $3, $4, $5, $6 FROM sponsors WHERE id = $1 AND hackathon_id = @hackathon_id
	`, p.SponsorID, p.PerTeam, p.NeedsApproval, p.Title, p.Description, p.LinkURL)
	if isUniqueViolation(err) {
		return ErrConflict
	}
	return rowsAffectedOrNotFound(res, err)
}

// UpdatePool changes how a pool gives codes out, never its codes or form.
// per_team is fixed once a code is handed out: a claimed code's owner is a
// hacker or a team, and switching would hide it and hand out more.
func (s *CodesStore) UpdatePool(ctx context.Context, p *CodePool) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	res, err := scoped(s.db).ExecContext(ctx, `
		UPDATE code_pools p
		SET per_team = $2, needs_approval = $3, title = $4, description = $5, link_url = $6
		WHERE p.sponsor_id = $1 AND p.sponsor_id IN `+hackathonSponsorIDs+`
		  AND (p.per_team = $2 OR NOT EXISTS (
		      SELECT 1 FROM sponsor_codes c WHERE c.sponsor_id = p.sponsor_id AND c.claimed_at IS NOT NULL))
	`, p.SponsorID, p.PerTeam, p.NeedsApproval, p.Title, p.Description, p.LinkURL)
	if err := rowsAffectedOrNotFound(res, err); !errors.Is(err, ErrNotFound) {
		return err
	}
	if _, err := s.GetPool(ctx, p.SponsorID); err != nil {
		return err
	}
	return ErrCodePoolOwnerFixed
}

func (s *CodesStore) UpdatePoolSchema(ctx context.Context, sponsorID string, fields []ApplicationSchemaField) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	raw, err := json.Marshal(fields)
	if err != nil {
		return err
	}
	res, err := scoped(s.db).ExecContext(ctx, `
		UPDATE code_pools SET request_schema = $2
		WHERE sponsor_id = $1 AND sponsor_id IN `+hackathonSponsorIDs, sponsorID, string(raw))
	return rowsAffectedOrNotFound(res, err)
}

// DeletePool removes a pool with its codes and requests, refused once any
// code has been handed out.
func (s *CodesStore) DeletePool(ctx context.Context, sponsorID string) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	res, err := scoped(s.db).ExecContext(ctx, `
		DELETE FROM code_pools p
		WHERE p.sponsor_id = $1 AND p.sponsor_id IN `+hackathonSponsorIDs+`
		  AND NOT EXISTS (SELECT 1 FROM sponsor_codes c WHERE c.sponsor_id = p.sponsor_id AND c.claimed_at IS NOT NULL)
	`, sponsorID)
	if err := rowsAffectedOrNotFound(res, err); !errors.Is(err, ErrNotFound) {
		return err
	}
	if _, err := s.GetPool(ctx, sponsorID); err != nil {
		return err
	}
	return ErrCodePoolInUse
}

// ImportCodes adds codes to a pool, skipping ones it already has, and
// reports how many were added. ErrNotFound unless the pool is one of this
// hackathon's.
func (s *CodesStore) ImportCodes(ctx context.Context, sponsorID string, codes []string) (int, error) {
	ctx, cancel := context.WithTimeout(ctx, 2*QueryTimeoutDuration)
	defer cancel()

	if _, err := s.GetPool(ctx, sponsorID); err != nil {
		return 0, err
	}
	res, err := s.db.ExecContext(ctx, `
		INSERT INTO sponsor_codes (sponsor_id, code)
		SELECT $1::uuid, unnest($2::text[])
		ON CONFLICT (sponsor_id, code) DO NOTHING
	`, sponsorID, codes)
	if isForeignKeyViolation(err) {
		return 0, ErrNotFound
	}
	if err != nil {
		return 0, err
	}
	n, err := res.RowsAffected()
	return int(n), err
}

// ownerSQL matches codes or requests belonging to a hacker or, in per-team
// pools, their team; someone with no team (a super admin) owns their own.
// It expects the pool aliased p and the row aliased x, with $1 the user and
// $2 their team (NULL when they have none).
const ownerSQL = `(CASE WHEN p.per_team AND $2::uuid IS NOT NULL THEN x.team_id = $2::uuid ELSE x.%s = $1::uuid END)`

// HeldCodes returns, per sponsor, the code userID holds or, for per-team
// pools, their team holds.
func (s *CodesStore) HeldCodes(ctx context.Context, userID string, teamID *string) (map[string]string, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	rows, err := scoped(s.db).QueryContext(ctx, `
		SELECT x.sponsor_id, x.code
		FROM sponsor_codes x
		JOIN code_pools p ON p.sponsor_id = x.sponsor_id
		WHERE x.sponsor_id IN `+hackathonSponsorIDs+` AND `+fmt.Sprintf(ownerSQL, "user_id"), userID, teamID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	held := map[string]string{}
	for rows.Next() {
		var sponsorID, code string
		if err := rows.Scan(&sponsorID, &code); err != nil {
			return nil, err
		}
		held[sponsorID] = code
	}
	return held, rows.Err()
}

// LatestRequests returns, per sponsor, the newest request sent by userID or,
// for per-team pools, by their team.
func (s *CodesStore) LatestRequests(ctx context.Context, userID string, teamID *string) (map[string]CodeRequest, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	requests, err := s.queryRequests(ctx, `
		WHERE r.id IN (
			SELECT DISTINCT ON (x.sponsor_id) x.id
			FROM code_requests x
			JOIN code_pools p ON p.sponsor_id = x.sponsor_id
			WHERE `+fmt.Sprintf(ownerSQL, "requester_id")+`
			ORDER BY x.sponsor_id, x.created_at DESC)`, userID, teamID)
	if err != nil {
		return nil, err
	}
	latest := make(map[string]CodeRequest, len(requests))
	for _, r := range requests {
		latest[r.SponsorID] = r
	}
	return latest, nil
}

// Claim gives owner a code from an instant pool and returns it; an owner who
// already holds one gets theirs back. ErrCodesExhausted when none are left.
// SKIP LOCKED lets a crowd claim at once without queueing on the same row.
func (s *CodesStore) Claim(ctx context.Context, sponsorID string, owner CodeOwner) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	for range 2 {
		var code string
		err := s.db.QueryRowContext(ctx, `
			WITH held AS (
				SELECT code FROM sponsor_codes
				WHERE sponsor_id = $1 AND (user_id = $2::uuid OR team_id = $3::uuid)
			), taken AS (
				UPDATE sponsor_codes SET user_id = $2::uuid, team_id = $3::uuid, claimed_at = now()
				WHERE id = (
					SELECT id FROM sponsor_codes
					WHERE sponsor_id = $1 AND claimed_at IS NULL AND NOT EXISTS (SELECT 1 FROM held)
					ORDER BY created_at, id
					LIMIT 1
					FOR UPDATE SKIP LOCKED)
				RETURNING code
			)
			SELECT code FROM held UNION ALL SELECT code FROM taken
		`, sponsorID, owner.UserID, owner.TeamID).Scan(&code)
		if errors.Is(err, sql.ErrNoRows) {
			return "", ErrCodesExhausted
		}
		// A double tap: the other claim won the owner key, so read theirs.
		if isUniqueViolation(err) {
			continue
		}
		return code, err
	}
	return "", ErrConflict
}

const codeRequestSelect = `
	SELECT r.id, r.sponsor_id, s.name, r.team_id, t.name, r.requester_id, r.status, r.responses, r.note,
	       d.email, r.decided_at, c.code, r.created_at, r.updated_at,
	       ARRAY(
	           SELECT DISTINCT u.email::text
	           FROM code_requests o
	           CROSS JOIN LATERAL unnest(o.member_ids) AS om(id)
	           JOIN users u ON u.id = om.id
	           WHERE o.sponsor_id = r.sponsor_id AND o.id <> r.id AND om.id = ANY(r.member_ids)
	           ORDER BY 1),
	       r.member_ids::text[]
	FROM code_requests r
	JOIN sponsors s ON s.id = r.sponsor_id AND s.hackathon_id = @hackathon_id
	LEFT JOIN teams t ON t.id = r.team_id
	LEFT JOIN users d ON d.id = r.decided_by
	LEFT JOIN sponsor_codes c ON c.id = r.code_id`

func (s *CodesStore) queryRequests(ctx context.Context, tail string, args ...any) ([]CodeRequest, error) {
	query, args, err := bindHackathon(ctx, s.db, codeRequestSelect+tail, args...)
	if err != nil {
		return nil, err
	}
	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	requests := []CodeRequest{}
	memberIDs := [][]string{}
	for rows.Next() {
		var r CodeRequest
		var repeats, members StringArray
		if err := rows.Scan(&r.ID, &r.SponsorID, &r.SponsorName, &r.TeamID, &r.TeamName, &r.RequesterID,
			&r.Status, &r.Responses, &r.Note, &r.DecidedByEmail, &r.DecidedAt, &r.Code,
			&r.CreatedAt, &r.UpdatedAt, &repeats, &members); err != nil {
			return nil, err
		}
		r.RepeatEmails = []string(repeats)
		if r.RepeatEmails == nil {
			r.RepeatEmails = []string{}
		}
		requests = append(requests, r)
		memberIDs = append(memberIDs, members)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return requests, s.attachMembers(ctx, requests, memberIDs)
}

// attachMembers fills in each request's members from the ids it recorded.
func (s *CodesStore) attachMembers(ctx context.Context, requests []CodeRequest, memberIDs [][]string) error {
	all := []string{}
	for i := range requests {
		requests[i].Members = []HardwareRequestMember{}
		all = append(all, memberIDs[i]...)
	}
	if len(all) == 0 {
		return nil
	}
	query, args, err := bindHackathon(ctx, s.db, `
		SELECT u.id, u.email, a.responses->>'first_name', a.responses->>'last_name',
		       EXISTS (SELECT 1 FROM scans s WHERE s.user_id = u.id AND s.hackathon_id = @hackathon_id AND s.scan_type IN (`+checkInScanTypesSQL+`)),
		       u.photo_path, u.profile_picture_url
		FROM users u
		LEFT JOIN applications a ON a.user_id = u.id AND a.hackathon_id = @hackathon_id
		WHERE u.id = ANY($1::uuid[])
	`, all)
	if err != nil {
		return err
	}
	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	byID := map[string]HardwareRequestMember{}
	for rows.Next() {
		var m HardwareRequestMember
		if err := rows.Scan(&m.UserID, &m.Email, &m.FirstName, &m.LastName, &m.CheckedIn,
			&m.PhotoPath, &m.ProfilePictureURL); err != nil {
			return err
		}
		byID[m.UserID] = m
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for i := range requests {
		for _, id := range memberIDs[i] {
			if m, ok := byID[id]; ok {
				requests[i].Members = append(requests[i].Members, m)
			}
		}
	}
	return nil
}

func (s *CodesStore) GetRequest(ctx context.Context, id string) (*CodeRequest, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	requests, err := s.queryRequests(ctx, ` WHERE r.id = $1`, id)
	if err != nil {
		return nil, err
	}
	if len(requests) == 0 {
		return nil, ErrNotFound
	}
	return &requests[0], nil
}

// CreateRequest sends a request for a code. memberIDs is the team as it
// stands, the requester first. Refused while the owner holds a code or has a
// request waiting.
func (s *CodesStore) CreateRequest(ctx context.Context, sponsorID, requesterID string, teamID *string, memberIDs []string, responses json.RawMessage) (*CodeRequest, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	// The pool lock keeps two teammates from both getting a request in.
	var perTeam bool
	err = scoped(tx).QueryRowContext(ctx, `
		SELECT per_team FROM code_pools WHERE sponsor_id = $1 AND sponsor_id IN `+hackathonSponsorIDs+` FOR UPDATE`,
		sponsorID).Scan(&perTeam)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	var held, pending bool
	if err := tx.QueryRowContext(ctx, `
		SELECT EXISTS (SELECT 1 FROM sponsor_codes x JOIN code_pools p ON p.sponsor_id = x.sponsor_id
		               WHERE x.sponsor_id = $3 AND `+fmt.Sprintf(ownerSQL, "user_id")+`),
		       EXISTS (SELECT 1 FROM code_requests x JOIN code_pools p ON p.sponsor_id = x.sponsor_id
		               WHERE x.sponsor_id = $3 AND x.status = 'pending' AND `+fmt.Sprintf(ownerSQL, "requester_id")+`)
	`, requesterID, teamID, sponsorID).Scan(&held, &pending); err != nil {
		return nil, err
	}
	if held {
		return nil, ErrCodeAlreadyHeld
	}
	if pending {
		return nil, ErrCodeRequestPending
	}
	var id string
	if err := tx.QueryRowContext(ctx, `
		INSERT INTO code_requests (sponsor_id, team_id, requester_id, member_ids, responses)
		VALUES ($1, $2, $3, $4::uuid[], $5)
		RETURNING id
	`, sponsorID, teamID, requesterID, memberIDs, responses).Scan(&id); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetRequest(ctx, id)
}

// codeRequestListLimit bounds the organizer queue.
// shortcut: no pagination, one request per team; page it if a tab ever nears this.
const codeRequestListLimit = 1000

// ListRequests returns one status tab (or "all"), searched by sponsor, team
// name or a member's name or email. Pending reads oldest first, as a queue.
func (s *CodesStore) ListRequests(ctx context.Context, filter, q string) ([]CodeRequest, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	order := "r.updated_at DESC"
	if filter == string(CodeRequestPending) {
		order = "r.created_at ASC"
	}
	return s.queryRequests(ctx, `
		WHERE ($1 = 'all' OR r.status::text = $1)
		  AND ($2 = '' OR s.name ILIKE '%' || $2 || '%' OR t.name ILIKE '%' || $2 || '%' OR EXISTS (
		      SELECT 1 FROM unnest(r.member_ids) AS rm(id)
		      JOIN users u ON u.id = rm.id
		      LEFT JOIN applications a ON a.user_id = u.id AND a.hackathon_id = @hackathon_id
		      WHERE u.email ILIKE '%' || $2 || '%'
		         OR concat_ws(' ', a.responses->>'first_name', a.responses->>'last_name') ILIKE '%' || $2 || '%'))
		ORDER BY `+order+`
		LIMIT $3`, filter, strings.TrimSpace(q), codeRequestListLimit)
}

func (s *CodesStore) CountRequests(ctx context.Context) (CodeRequestCounts, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	var c CodeRequestCounts
	err := scoped(s.db).QueryRowContext(ctx, `
		SELECT COUNT(*) FILTER (WHERE status = 'pending'),
		       COUNT(*) FILTER (WHERE status = 'approved'),
		       COUNT(*) FILTER (WHERE status = 'rejected')
		FROM code_requests
		WHERE sponsor_id IN `+hackathonSponsorIDs+`
	`).Scan(&c.Pending, &c.Approved, &c.Rejected)
	return c, err
}

// lockPendingRequest locks a request for a decision, refusing one already made.
func lockPendingRequest(ctx context.Context, tx *sql.Tx, id string) (sponsorID string, teamID, requesterID *string, err error) {
	var status CodeRequestStatus
	err = scoped(tx).QueryRowContext(ctx, `
		SELECT sponsor_id, team_id, requester_id, status FROM code_requests
		WHERE id = $1 AND sponsor_id IN `+hackathonSponsorIDs+` FOR UPDATE
	`, id).Scan(&sponsorID, &teamID, &requesterID, &status)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil, nil, ErrNotFound
	}
	if err == nil && status != CodeRequestPending {
		err = ErrCodeRequestState
	}
	return sponsorID, teamID, requesterID, err
}

// ApproveRequest gives the request's team (or requester, for a per-hacker
// pool) a free code.
func (s *CodesStore) ApproveRequest(ctx context.Context, id, adminID, note string) (*CodeRequest, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	sponsorID, teamID, requesterID, err := lockPendingRequest(ctx, tx, id)
	if err != nil {
		return nil, err
	}
	var perTeam bool
	if err := tx.QueryRowContext(ctx, `SELECT per_team FROM code_pools WHERE sponsor_id = $1`, sponsorID).Scan(&perTeam); err != nil {
		return nil, err
	}
	owner := CodeOwner{UserID: requesterID}
	// A team that has since broken up falls back to the requester.
	if perTeam && teamID != nil {
		owner = CodeOwner{TeamID: teamID}
	}
	var codeID string
	err = tx.QueryRowContext(ctx, `
		UPDATE sponsor_codes SET user_id = $2::uuid, team_id = $3::uuid, claimed_at = now()
		WHERE id = (
			SELECT id FROM sponsor_codes
			WHERE sponsor_id = $1 AND claimed_at IS NULL
			ORDER BY created_at, id
			LIMIT 1
			FOR UPDATE SKIP LOCKED)
		RETURNING id
	`, sponsorID, owner.UserID, owner.TeamID).Scan(&codeID)
	switch {
	case errors.Is(err, sql.ErrNoRows):
		return nil, ErrCodesExhausted
	case isUniqueViolation(err):
		return nil, ErrCodeAlreadyHeld
	case err != nil:
		return nil, err
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE code_requests
		SET status = 'approved', code_id = $2, note = $3, decided_by = $4, decided_at = now()
		WHERE id = $1
	`, id, codeID, note, adminID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetRequest(ctx, id)
}

func (s *CodesStore) RejectRequest(ctx context.Context, id, adminID, note string) (*CodeRequest, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	if _, _, _, err := lockPendingRequest(ctx, tx, id); err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE code_requests SET status = 'rejected', note = $2, decided_by = $3, decided_at = now()
		WHERE id = $1
	`, id, note, adminID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetRequest(ctx, id)
}
