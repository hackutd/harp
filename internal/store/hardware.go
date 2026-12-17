package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
)

// HardwarePickupWindow is how long an approval holds hardware for the team to
// pick it up. After it the hold lapses on its own and the units count as free.
const HardwarePickupWindow = time.Hour

type HardwareRequestStatus string

const (
	HardwareRequestPending    HardwareRequestStatus = "pending"
	HardwareRequestApproved   HardwareRequestStatus = "approved"
	HardwareRequestRejected   HardwareRequestStatus = "rejected"
	HardwareRequestCancelled  HardwareRequestStatus = "cancelled"
	HardwareRequestCheckedOut HardwareRequestStatus = "checked_out"
	HardwareRequestReturned   HardwareRequestStatus = "returned"
)

// Hardware request refusals. ErrHardwareRequestState is a race (someone else
// moved the request first); the rest are bad input.
var (
	ErrHardwareRequestState     = errors.New("this request has already moved on; refresh to see where it is")
	ErrHardwareUnknownItem      = errors.New("one of those items isn't available")
	ErrHardwareNotRequested     = errors.New("only items the team asked for can be approved")
	ErrHardwareLicenseHolder    = errors.New("the license must belong to someone on the team")
	ErrHardwareNotOnRequest     = errors.New("that item isn't on this request")
	ErrHardwareConsumableReturn = errors.New("consumables are handed out, not returned")
)

// HardwareTeamLicensesError refuses a checkout of hardware that needs every
// teammate's driver's license when some are missing.
type HardwareTeamLicensesError struct {
	Missing int
}

func (e *HardwareTeamLicensesError) Error() string {
	if e.Missing == 1 {
		return "this hardware needs every teammate's driver's license: 1 is still missing"
	}
	return fmt.Sprintf("this hardware needs every teammate's driver's license: %d are still missing", e.Missing)
}

// HardwareOverReturnError refuses a return of more units than are still out.
type HardwareOverReturnError struct {
	Item        string
	Outstanding int
}

func (e *HardwareOverReturnError) Error() string {
	return fmt.Sprintf("only %d %s still out", e.Outstanding, e.Item)
}

// HardwareStockError refuses a hold or checkout that wants more units of an
// item than are free. It is a conflict: someone else got there first.
type HardwareStockError struct {
	Item      string
	Available int
}

func (e *HardwareStockError) Error() string {
	return fmt.Sprintf("only %d %s left", e.Available, e.Item)
}

func (e *HardwareStockError) Unwrap() error { return ErrConflict }

// HardwareItem is one kind of hardware with its stock. The counts are derived
// from the request lines, never stored.
type HardwareItem struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Category    string `json:"category"`
	Description string `json:"description"`
	PartNumber  string `json:"part_number"`
	Quantity    int    `json:"quantity"`
	Consumable  bool   `json:"consumable"`
	Hidden      bool   `json:"hidden"`
	// RequiresTeamLicenses lends the item only against every teammate's
	// driver's license, not just one.
	RequiresTeamLicenses bool      `json:"requires_team_licenses"`
	HasPhoto             bool      `json:"-"`
	PhotoData            string    `json:"-"`
	PhotoContentType     string    `json:"-"`
	CreatedAt            time.Time `json:"created_at"`
	UpdatedAt            time.Time `json:"updated_at"`
	// Held is approved for a team that hasn't picked it up yet.
	Held int `json:"held"`
	// Out is lent out and not back yet.
	Out int `json:"out"`
	// Given is consumables handed out.
	Given int `json:"given"`
	// Missing is lent out on a request that was closed without it coming back.
	Missing int `json:"missing"`
}

// Available is what can still be held or handed out.
func (i HardwareItem) Available() int {
	return max(i.Quantity-i.Held-i.Out-i.Given-i.Missing, 0)
}

type HardwareRequestMember struct {
	UserID    string  `json:"user_id"`
	Email     string  `json:"email"`
	FirstName *string `json:"first_name"`
	LastName  *string `json:"last_name"`
	CheckedIn bool    `json:"checked_in"`
	// The teammate's own license, held on a checkout that needed the whole
	// team's. Nil on the usual one-license checkout.
	LicenseCollectedAt *time.Time `json:"license_collected_at"`
	LicenseSlot        string     `json:"license_slot,omitempty"`
	LicenseReturnedAt  *time.Time `json:"license_returned_at"`
	PhotoPath          *string    `json:"-"`
	ProfilePictureURL  *string    `json:"-"`
}

type HardwareRequestLine struct {
	ItemID     string `json:"item_id"`
	Name       string `json:"name"`
	Consumable bool   `json:"consumable"`
	// RequiresTeamLicenses is the item's flag.
	RequiresTeamLicenses bool `json:"requires_team_licenses"`
	Requested            int  `json:"requested"`
	Approved             int  `json:"approved"`
	CheckedOut           int  `json:"checked_out"`
	Returned             int  `json:"returned"`
}

type HardwareRequest struct {
	ID          string                `json:"id"`
	RequesterID *string               `json:"requester_id"`
	TeamID      *string               `json:"team_id"`
	TeamName    *string               `json:"team_name"`
	Status      HardwareRequestStatus `json:"status"`
	// Expired is an approval whose pickup window has passed.
	Expired           bool                    `json:"expired"`
	Responses         json.RawMessage         `json:"responses" swaggertype:"object"`
	DecidedByEmail    *string                 `json:"decided_by_email,omitempty"`
	DecidedAt         *time.Time              `json:"decided_at"`
	PickupBy          *time.Time              `json:"pickup_by"`
	DecisionNote      string                  `json:"decision_note"`
	CheckedOutByEmail *string                 `json:"checked_out_by_email,omitempty"`
	CheckedOutAt      *time.Time              `json:"checked_out_at"`
	LicenseUserID     *string                 `json:"license_user_id,omitempty"`
	LicenseSlot       string                  `json:"license_slot,omitempty"`
	CheckoutNotes     string                  `json:"checkout_notes,omitempty"`
	ReturnedAt        *time.Time              `json:"returned_at"`
	LicenseReturnedAt *time.Time              `json:"license_returned_at,omitempty"`
	ReturnNotes       string                  `json:"return_notes,omitempty"`
	CreatedAt         time.Time               `json:"created_at"`
	UpdatedAt         time.Time               `json:"updated_at"`
	Members           []HardwareRequestMember `json:"members"`
	Lines             []HardwareRequestLine   `json:"lines"`
}

// HardwareLineQuantity is one item and how many of it, as a team asks or an
// organizer approves, hands out or takes back.
type HardwareLineQuantity struct {
	ItemID   string
	Quantity int
}

// HardwareTeamMember is a would-be teammate looked up by email, with whether
// they pass the same gate as the hardware page.
type HardwareTeamMember struct {
	UserID string
	Email  string
	Role   UserRole
	Member bool
}

// HardwareEligibility is a user's standing for the hardware page: Member opens
// it (the directory's RSVP rule), CheckedIn lets them ask for hardware.
type HardwareEligibility struct {
	Member    bool
	CheckedIn bool
}

// Request list filters. "held" and "expired" both mean approved, split by
// whether the pickup window has passed.
const (
	HardwareFilterAll     = "all"
	HardwareFilterPending = "pending"
	HardwareFilterHeld    = "held"
	HardwareFilterExpired = "expired"
	HardwareFilterOut     = "out"
	HardwareFilterClosed  = "closed"
)

var hardwareFilterSQL = map[string]string{
	HardwareFilterAll:     `TRUE`,
	HardwareFilterPending: `r.status = 'pending'`,
	HardwareFilterHeld:    `r.status = 'approved' AND r.pickup_by > now()`,
	HardwareFilterExpired: `r.status = 'approved' AND r.pickup_by <= now()`,
	HardwareFilterOut:     `r.status = 'checked_out'`,
	HardwareFilterClosed:  `r.status IN ('returned', 'rejected', 'cancelled')`,
}

// ValidHardwareFilter reports whether filter is one List understands.
func ValidHardwareFilter(filter string) bool {
	_, ok := hardwareFilterSQL[filter]
	return ok
}

// HardwareRequestCounts is how many requests each filter tab holds.
type HardwareRequestCounts struct {
	Pending int `json:"pending"`
	Held    int `json:"held"`
	Expired int `json:"expired"`
	Out     int `json:"out"`
	Closed  int `json:"closed"`
}

type HardwareStore struct {
	db *sql.DB
}

// hardwareItemsSQL lists items with their derived counts. $1 is a request to
// leave out of the counts (NULL for none), so re-approving or checking out a
// request doesn't compete with its own hold; $2 includes hidden items; $3
// narrows to some item ids (empty for all).
const hardwareItemsSQL = `
	WITH counts AS (
		SELECT l.item_id,
		       SUM(l.approved) FILTER (WHERE r.status = 'approved' AND r.pickup_by > now()) AS held,
		       SUM(l.checked_out - l.returned) FILTER (WHERE r.status = 'checked_out' AND NOT i.consumable) AS out,
		       SUM(l.checked_out - l.returned) FILTER (WHERE r.status IN ('checked_out', 'returned') AND i.consumable) AS given,
		       SUM(l.checked_out - l.returned) FILTER (WHERE r.status = 'returned' AND NOT i.consumable) AS missing
		FROM hardware_request_lines l
		JOIN hardware_requests r ON r.id = l.request_id
		JOIN hardware_items i ON i.id = l.item_id
		WHERE r.id IS DISTINCT FROM $1::uuid
		GROUP BY l.item_id
	)
	SELECT i.id, i.name, i.category, i.description, i.part_number, i.quantity, i.consumable, i.hidden,
	       i.requires_team_licenses, i.photo_data <> '', i.created_at, i.updated_at,
	       COALESCE(c.held, 0), COALESCE(c.out, 0), COALESCE(c.given, 0), COALESCE(c.missing, 0)
	FROM hardware_items i
	LEFT JOIN counts c ON c.item_id = i.id
	WHERE i.hackathon_id = @hackathon_id AND ($2 OR NOT i.hidden) AND (cardinality($3::uuid[]) = 0 OR i.id = ANY($3::uuid[]))
	ORDER BY lower(i.category), lower(i.name)`

func listHardwareItems(ctx context.Context, q querier, excludeRequest *string, includeHidden bool, ids []string) ([]HardwareItem, error) {
	if ids == nil {
		ids = []string{}
	}
	rows, err := scoped(q).QueryContext(ctx, hardwareItemsSQL, excludeRequest, includeHidden, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := []HardwareItem{}
	for rows.Next() {
		var i HardwareItem
		if err := rows.Scan(&i.ID, &i.Name, &i.Category, &i.Description, &i.PartNumber, &i.Quantity,
			&i.Consumable, &i.Hidden, &i.RequiresTeamLicenses, &i.HasPhoto, &i.CreatedAt, &i.UpdatedAt,
			&i.Held, &i.Out, &i.Given, &i.Missing); err != nil {
			return nil, err
		}
		items = append(items, i)
	}
	return items, rows.Err()
}

// ListItems returns the inventory with counts, hidden items only for organizers.
func (s *HardwareStore) ListItems(ctx context.Context, includeHidden bool) ([]HardwareItem, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	return listHardwareItems(ctx, s.db, nil, includeHidden, nil)
}

// GetItem returns one item with its photo bytes, for the photo route.
func (s *HardwareStore) GetItem(ctx context.Context, id string) (*HardwareItem, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	var i HardwareItem
	err := scoped(s.db).QueryRowContext(ctx, `
		SELECT id, name, category, description, part_number, quantity, consumable, hidden, requires_team_licenses,
		       photo_data, photo_content_type, created_at, updated_at
		FROM hardware_items WHERE id = $1 AND hackathon_id = @hackathon_id
	`, id).Scan(&i.ID, &i.Name, &i.Category, &i.Description, &i.PartNumber, &i.Quantity, &i.Consumable, &i.Hidden,
		&i.RequiresTeamLicenses, &i.PhotoData, &i.PhotoContentType, &i.CreatedAt, &i.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	i.HasPhoto = i.PhotoData != ""
	return &i, nil
}

func (s *HardwareStore) CreateItem(ctx context.Context, i *HardwareItem) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	return scoped(s.db).QueryRowContext(ctx, `
		INSERT INTO hardware_items (hackathon_id, name, category, description, part_number, quantity, consumable, hidden, requires_team_licenses)
		VALUES (@hackathon_id, $1, $2, $3, $4, $5, $6, $7, $8)
		RETURNING id, created_at, updated_at
	`, i.Name, i.Category, i.Description, i.PartNumber, i.Quantity, i.Consumable, i.Hidden, i.RequiresTeamLicenses).
		Scan(&i.ID, &i.CreatedAt, &i.UpdatedAt)
}

func (s *HardwareStore) UpdateItem(ctx context.Context, i *HardwareItem) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	err := scoped(s.db).QueryRowContext(ctx, `
		UPDATE hardware_items
		SET name = $1, category = $2, description = $3, part_number = $4, quantity = $5, consumable = $6, hidden = $7,
		    requires_team_licenses = $8
		WHERE id = $9 AND hackathon_id = @hackathon_id
		RETURNING photo_data <> '', created_at, updated_at
	`, i.Name, i.Category, i.Description, i.PartNumber, i.Quantity, i.Consumable, i.Hidden, i.RequiresTeamLicenses, i.ID).
		Scan(&i.HasPhoto, &i.CreatedAt, &i.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNotFound
	}
	return err
}

// DeleteItem removes an item and its lines on closed requests, along with any
// closed request that named nothing else. An item still on a pending,
// approved or checked-out request is a conflict.
func (s *HardwareStore) DeleteItem(ctx context.Context, id string) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	// The lock makes a request naming the item wait for this, then fail its foreign key.
	err = scoped(tx).QueryRowContext(ctx, `SELECT id FROM hardware_items WHERE id = $1 AND hackathon_id = @hackathon_id FOR UPDATE`, id).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return err
	}

	var open bool
	if err := tx.QueryRowContext(ctx, `
		SELECT EXISTS (
			SELECT 1 FROM hardware_request_lines l
			JOIN hardware_requests r ON r.id = l.request_id
			WHERE l.item_id = $1 AND NOT (`+hardwareFilterSQL[HardwareFilterClosed]+`))
	`, id).Scan(&open); err != nil {
		return err
	}
	if open {
		return ErrConflict
	}

	for _, q := range []string{
		`DELETE FROM hardware_requests r
		 WHERE EXISTS (SELECT 1 FROM hardware_request_lines l WHERE l.request_id = r.id AND l.item_id = $1)
		   AND NOT EXISTS (SELECT 1 FROM hardware_request_lines l WHERE l.request_id = r.id AND l.item_id <> $1)`,
		`DELETE FROM hardware_request_lines WHERE item_id = $1`,
		`DELETE FROM hardware_items WHERE id = $1`,
	} {
		if _, err := tx.ExecContext(ctx, q, id); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// UpdatePhoto sets an item's photo; empty data removes it.
func (s *HardwareStore) UpdatePhoto(ctx context.Context, id, data, contentType string) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	result, err := scoped(s.db).ExecContext(ctx,
		`UPDATE hardware_items SET photo_data = $1, photo_content_type = $2 WHERE id = $3 AND hackathon_id = @hackathon_id`,
		data, contentType, id)
	if err != nil {
		return err
	}
	if n, err := result.RowsAffected(); err != nil {
		return err
	} else if n == 0 {
		return ErrNotFound
	}
	return nil
}

// Eligibility reports whether userID passes the directory's RSVP rule and has
// been scanned in at the event.
func (s *HardwareStore) Eligibility(ctx context.Context, userID string) (HardwareEligibility, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	var e HardwareEligibility
	query, args, err := bindHackathon(ctx, s.db, `
		SELECT
			EXISTS (
				SELECT 1 FROM applications a
				LEFT JOIN walk_ins w ON w.user_id = a.user_id AND w.hackathon_id = a.hackathon_id
				WHERE a.user_id = $1 AND a.hackathon_id = @hackathon_id AND `+directoryMembership+`
			),
			EXISTS (SELECT 1 FROM scans s WHERE s.user_id = $1 AND s.hackathon_id = @hackathon_id AND s.scan_type IN (`+checkInScanTypesSQL+`))
	`, userID)
	if err != nil {
		return e, err
	}
	err = s.db.QueryRowContext(ctx, query, args...).Scan(&e.Member, &e.CheckedIn)
	return e, err
}

// ResolveTeam looks up the users behind emails. Emails without an account are
// simply absent from the result.
func (s *HardwareStore) ResolveTeam(ctx context.Context, emails []string) ([]HardwareTeamMember, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query, args, err := bindHackathon(ctx, s.db, `
		SELECT u.id, u.email, u.role,
		       EXISTS (
		           SELECT 1 FROM applications a
		           LEFT JOIN walk_ins w ON w.user_id = a.user_id AND w.hackathon_id = a.hackathon_id
		           WHERE a.user_id = u.id AND a.hackathon_id = @hackathon_id AND `+directoryMembership+`
		       )
		FROM users u
		WHERE u.email = ANY($1::citext[])
	`, emails)
	if err != nil {
		return nil, err
	}

	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	team := []HardwareTeamMember{}
	for rows.Next() {
		var m HardwareTeamMember
		if err := rows.Scan(&m.UserID, &m.Email, &m.Role, &m.Member); err != nil {
			return nil, err
		}
		team = append(team, m)
	}
	return team, rows.Err()
}

// CreateRequest files a pending request for a team; memberIDs is who is on it
// now. Every line must name a visible item; ErrNotFound otherwise.
func (s *HardwareStore) CreateRequest(ctx context.Context, requesterID, teamID string, memberIDs []string, lines []HardwareLineQuantity, responses json.RawMessage) (*HardwareRequest, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	ids := make([]string, len(lines))
	for i, l := range lines {
		ids[i] = l.ItemID
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var visible int
	if err := scoped(tx).QueryRowContext(ctx,
		`SELECT COUNT(*) FROM hardware_items WHERE id = ANY($1::uuid[]) AND NOT hidden AND hackathon_id = @hackathon_id`,
		ids).Scan(&visible); err != nil {
		return nil, err
	}
	if visible != len(ids) {
		return nil, ErrHardwareUnknownItem
	}

	var id string
	if err := scoped(tx).QueryRowContext(ctx,
		`INSERT INTO hardware_requests (hackathon_id, requester_id, team_id, responses) VALUES (@hackathon_id, $1, $2, $3) RETURNING id`,
		requesterID, teamID, responses).Scan(&id); err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO hardware_request_members (request_id, user_id)
		SELECT $1::uuid, unnest($2::uuid[])
	`, id, memberIDs); err != nil {
		return nil, err
	}
	for _, l := range lines {
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO hardware_request_lines (request_id, item_id, requested) VALUES ($1, $2, $3)`,
			id, l.ItemID, l.Quantity); err != nil {
			return nil, err
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetRequest(ctx, id)
}

const hardwareRequestSelect = `
	SELECT r.id, r.requester_id, r.team_id, t.name, r.status, r.status = 'approved' AND r.pickup_by <= now(), r.responses,
	       d.email, r.decided_at, r.pickup_by, r.decision_note,
	       c.email, r.checked_out_at, r.license_user_id, r.license_slot, r.checkout_notes,
	       r.returned_at, r.license_returned_at, r.return_notes, r.created_at, r.updated_at
	FROM hardware_requests r
	LEFT JOIN teams t ON t.id = r.team_id
	LEFT JOIN users d ON d.id = r.decided_by
	LEFT JOIN users c ON c.id = r.checked_out_by`

func scanHardwareRequests(rows *sql.Rows) ([]HardwareRequest, error) {
	defer rows.Close()
	requests := []HardwareRequest{}
	for rows.Next() {
		var r HardwareRequest
		if err := rows.Scan(&r.ID, &r.RequesterID, &r.TeamID, &r.TeamName, &r.Status, &r.Expired, &r.Responses,
			&r.DecidedByEmail, &r.DecidedAt, &r.PickupBy, &r.DecisionNote,
			&r.CheckedOutByEmail, &r.CheckedOutAt, &r.LicenseUserID, &r.LicenseSlot, &r.CheckoutNotes,
			&r.ReturnedAt, &r.LicenseReturnedAt, &r.ReturnNotes, &r.CreatedAt, &r.UpdatedAt); err != nil {
			return nil, err
		}
		requests = append(requests, r)
	}
	return requests, rows.Err()
}

// attachTeamsAndLines fills in each request's members and lines, two queries
// for the whole page.
func (s *HardwareStore) attachTeamsAndLines(ctx context.Context, requests []HardwareRequest) error {
	if len(requests) == 0 {
		return nil
	}
	ids := make([]string, len(requests))
	byID := make(map[string]*HardwareRequest, len(requests))
	for i := range requests {
		ids[i] = requests[i].ID
		requests[i].Members = []HardwareRequestMember{}
		requests[i].Lines = []HardwareRequestLine{}
		byID[requests[i].ID] = &requests[i]
	}

	query, args, err := bindHackathon(ctx, s.db, `
		SELECT m.request_id, u.id, u.email, a.responses->>'first_name', a.responses->>'last_name',
		       EXISTS (SELECT 1 FROM scans s WHERE s.user_id = u.id AND s.hackathon_id = @hackathon_id AND s.scan_type IN (`+checkInScanTypesSQL+`)),
		       m.license_collected_at, m.license_slot, m.license_returned_at,
		       u.photo_path, u.profile_picture_url
		FROM hardware_request_members m
		JOIN hardware_requests r ON r.id = m.request_id
		JOIN users u ON u.id = m.user_id
		LEFT JOIN applications a ON a.user_id = u.id AND a.hackathon_id = @hackathon_id
		WHERE m.request_id = ANY($1::uuid[])
		ORDER BY u.id = r.requester_id DESC, u.email
	`, ids)
	if err != nil {
		return err
	}

	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var requestID string
		var m HardwareRequestMember
		if err := rows.Scan(&requestID, &m.UserID, &m.Email, &m.FirstName, &m.LastName, &m.CheckedIn,
			&m.LicenseCollectedAt, &m.LicenseSlot, &m.LicenseReturnedAt,
			&m.PhotoPath, &m.ProfilePictureURL); err != nil {
			return err
		}
		byID[requestID].Members = append(byID[requestID].Members, m)
	}
	if err := rows.Err(); err != nil {
		return err
	}

	lineRows, err := s.db.QueryContext(ctx, `
		SELECT l.request_id, l.item_id, i.name, i.consumable, i.requires_team_licenses,
		       l.requested, l.approved, l.checked_out, l.returned
		FROM hardware_request_lines l
		JOIN hardware_items i ON i.id = l.item_id
		WHERE l.request_id = ANY($1::uuid[])
		ORDER BY lower(i.category), lower(i.name)
	`, ids)
	if err != nil {
		return err
	}
	defer lineRows.Close()
	for lineRows.Next() {
		var requestID string
		var l HardwareRequestLine
		if err := lineRows.Scan(&requestID, &l.ItemID, &l.Name, &l.Consumable, &l.RequiresTeamLicenses, &l.Requested, &l.Approved,
			&l.CheckedOut, &l.Returned); err != nil {
			return err
		}
		byID[requestID].Lines = append(byID[requestID].Lines, l)
	}
	return lineRows.Err()
}

func (s *HardwareStore) GetRequest(ctx context.Context, id string) (*HardwareRequest, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	rows, err := scoped(s.db).QueryContext(ctx, hardwareRequestSelect+` WHERE r.id = $1 AND r.hackathon_id = @hackathon_id`, id)
	if err != nil {
		return nil, err
	}
	requests, err := scanHardwareRequests(rows)
	if err != nil {
		return nil, err
	}
	if len(requests) == 0 {
		return nil, ErrNotFound
	}
	if err := s.attachTeamsAndLines(ctx, requests); err != nil {
		return nil, err
	}
	return &requests[0], nil
}

// ListForUser returns the requests userID is on, or that their team filed
// before they joined (those count toward their cap), newest first.
func (s *HardwareStore) ListForUser(ctx context.Context, userID string) ([]HardwareRequest, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	rows, err := scoped(s.db).QueryContext(ctx, hardwareRequestSelect+`
		WHERE r.hackathon_id = @hackathon_id
		  AND (r.id IN (SELECT request_id FROM hardware_request_members WHERE user_id = $1)
		       OR r.team_id = (SELECT team_id FROM team_members WHERE user_id = $1 AND hackathon_id = @hackathon_id))
		ORDER BY r.created_at DESC`, userID)
	if err != nil {
		return nil, err
	}
	requests, err := scanHardwareRequests(rows)
	if err != nil {
		return nil, err
	}
	return requests, s.attachTeamsAndLines(ctx, requests)
}

// CountOpenForTeam is how many undecided or held requests teamID has. It
// bounds how many a team can file.
func (s *HardwareStore) CountOpenForTeam(ctx context.Context, teamID string) (int, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	var n int
	err := s.db.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM hardware_requests r
		WHERE r.status IN ('pending', 'approved') AND r.team_id = $1
	`, teamID).Scan(&n)
	return n, err
}

// ClaimLapsedHolds marks every approved request whose pickup window has
// passed and whose team hasn't been told yet, and returns them. Marking and
// reading happen in one statement, so two instances sweeping at once can't
// both tell the same team.
func (s *HardwareStore) ClaimLapsedHolds(ctx context.Context) ([]HardwareRequest, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	rows, err := scoped(s.db).QueryContext(ctx, `
		WITH lapsed AS (
			UPDATE hardware_requests SET lapse_notified_at = now()
			WHERE hackathon_id = @hackathon_id AND status = 'approved' AND pickup_by <= now() AND lapse_notified_at IS NULL
			RETURNING id
		)`+hardwareRequestSelect+`
		JOIN lapsed ON lapsed.id = r.id`)
	if err != nil {
		return nil, err
	}
	requests, err := scanHardwareRequests(rows)
	if err != nil {
		return nil, err
	}
	return requests, s.attachTeamsAndLines(ctx, requests)
}

// hardwareListLimit bounds the organizer queue.
// shortcut: no pagination, a hackathon files a few hundred requests at most; page it if a tab ever nears this.
const hardwareListLimit = 500

// List returns the requests in one filter tab, optionally searched by a team
// member's name or email. Open tabs read oldest first, as a queue; closed
// reads newest first.
func (s *HardwareStore) List(ctx context.Context, filter, q string) ([]HardwareRequest, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	where, ok := hardwareFilterSQL[filter]
	if !ok {
		return nil, fmt.Errorf("unknown hardware filter %q", filter)
	}
	order := "r.created_at ASC"
	if filter == HardwareFilterClosed || filter == HardwareFilterAll {
		order = "r.updated_at DESC"
	}

	query, args, err := bindHackathon(ctx, s.db, hardwareRequestSelect+`
		WHERE r.hackathon_id = @hackathon_id AND `+where+`
		  AND ($1 = '' OR t.name ILIKE '%' || $1 || '%' OR EXISTS (
		      SELECT 1 FROM hardware_request_members m
		      JOIN users u ON u.id = m.user_id
		      LEFT JOIN applications a ON a.user_id = m.user_id AND a.hackathon_id = @hackathon_id
		      WHERE m.request_id = r.id
		        AND (u.email ILIKE '%' || $1 || '%'
		             OR concat_ws(' ', a.responses->>'first_name', a.responses->>'last_name') ILIKE '%' || $1 || '%')))
		ORDER BY `+order+`
		LIMIT $2`, strings.TrimSpace(q), hardwareListLimit)
	if err != nil {
		return nil, err
	}

	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	requests, err := scanHardwareRequests(rows)
	if err != nil {
		return nil, err
	}
	return requests, s.attachTeamsAndLines(ctx, requests)
}

func (s *HardwareStore) Counts(ctx context.Context) (HardwareRequestCounts, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	var c HardwareRequestCounts
	err := scoped(s.db).QueryRowContext(ctx, `
		SELECT COUNT(*) FILTER (WHERE `+hardwareFilterSQL[HardwareFilterPending]+`),
		       COUNT(*) FILTER (WHERE `+hardwareFilterSQL[HardwareFilterHeld]+`),
		       COUNT(*) FILTER (WHERE `+hardwareFilterSQL[HardwareFilterExpired]+`),
		       COUNT(*) FILTER (WHERE `+hardwareFilterSQL[HardwareFilterOut]+`),
		       COUNT(*) FILTER (WHERE `+hardwareFilterSQL[HardwareFilterClosed]+`)
		FROM hardware_requests r
		WHERE r.hackathon_id = @hackathon_id
	`).Scan(&c.Pending, &c.Held, &c.Expired, &c.Out, &c.Closed)
	return c, err
}

// lockRequest locks a request for a state change and refuses it unless it is
// in one of the allowed statuses.
func lockRequest(ctx context.Context, tx *sql.Tx, id string, allowed ...HardwareRequestStatus) error {
	var status HardwareRequestStatus
	err := scoped(tx).QueryRowContext(ctx,
		`SELECT status FROM hardware_requests WHERE id = $1 AND hackathon_id = @hackathon_id FOR UPDATE`, id).Scan(&status)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return err
	}
	for _, a := range allowed {
		if status == a {
			return nil
		}
	}
	return ErrHardwareRequestState
}

// reserveStock locks the items in lines and checks each wants no more than is
// free, not counting request id's own hold.
func reserveStock(ctx context.Context, tx *sql.Tx, id string, lines []HardwareLineQuantity) error {
	ids := make([]string, len(lines))
	for i, l := range lines {
		ids[i] = l.ItemID
	}
	// Locked in id order so two desks reserving overlapping items can't deadlock.
	if _, err := tx.ExecContext(ctx, `SELECT id FROM hardware_items WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE`, ids); err != nil {
		return err
	}

	items, err := listHardwareItems(ctx, tx, &id, true, ids)
	if err != nil {
		return err
	}
	if len(items) != len(ids) {
		return ErrHardwareUnknownItem
	}
	byID := make(map[string]HardwareItem, len(items))
	for _, i := range items {
		byID[i.ID] = i
	}
	for _, l := range lines {
		if item := byID[l.ItemID]; l.Quantity > item.Available() {
			return &HardwareStockError{Item: item.Name, Available: item.Available()}
		}
	}
	return nil
}

// Approve holds hardware for a pending request, or replaces the hold on an
// approved one (which also restarts a lapsed pickup window). Only lines the
// team asked for can be approved; lines left out are approved at zero. The
// bool reports that a live hold was replaced, as opposed to a first approval
// or one of a lapsed hold.
func (s *HardwareStore) Approve(ctx context.Context, id, adminID string, lines []HardwareLineQuantity, note string) (*HardwareRequest, bool, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, false, err
	}
	defer tx.Rollback()

	if err := lockRequest(ctx, tx, id, HardwareRequestPending, HardwareRequestApproved); err != nil {
		return nil, false, err
	}
	var live bool
	if err := tx.QueryRowContext(ctx,
		`SELECT status = 'approved' AND pickup_by > now() FROM hardware_requests WHERE id = $1`, id).Scan(&live); err != nil {
		return nil, false, err
	}
	if err := reserveStock(ctx, tx, id, lines); err != nil {
		return nil, false, err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE hardware_request_lines SET approved = 0 WHERE request_id = $1`, id); err != nil {
		return nil, false, err
	}
	for _, l := range lines {
		result, err := tx.ExecContext(ctx, `
			UPDATE hardware_request_lines SET approved = $3
			WHERE request_id = $1 AND item_id = $2 AND requested > 0
		`, id, l.ItemID, l.Quantity)
		if err != nil {
			return nil, false, err
		}
		if n, err := result.RowsAffected(); err != nil {
			return nil, false, err
		} else if n == 0 {
			return nil, false, ErrHardwareNotRequested
		}
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE hardware_requests
		SET status = 'approved', decided_by = $2, decided_at = now(), pickup_by = now() + $3::interval,
		    decision_note = $4, lapse_notified_at = NULL
		WHERE id = $1
	`, id, adminID, fmt.Sprintf("%d seconds", int(HardwarePickupWindow.Seconds())), note); err != nil {
		return nil, false, err
	}
	if err := tx.Commit(); err != nil {
		return nil, false, err
	}
	req, err := s.GetRequest(ctx, id)
	return req, live, err
}

// Reject turns down a pending request, or releases an approved hold.
func (s *HardwareStore) Reject(ctx context.Context, id, adminID, note string) (*HardwareRequest, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	if err := lockRequest(ctx, tx, id, HardwareRequestPending, HardwareRequestApproved); err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE hardware_requests
		SET status = 'rejected', decided_by = $2, decided_at = now(), pickup_by = NULL, decision_note = $3
		WHERE id = $1
	`, id, adminID, note); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetRequest(ctx, id)
}

// Cancel withdraws a request for someone on it or on its team now, before
// pickup.
func (s *HardwareStore) Cancel(ctx context.Context, id, userID string) (*HardwareRequest, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var member bool
	if err := tx.QueryRowContext(ctx, `
		SELECT EXISTS (SELECT 1 FROM hardware_request_members WHERE request_id = $1 AND user_id = $2)
		    OR EXISTS (SELECT 1 FROM hardware_requests r JOIN team_members m ON m.team_id = r.team_id
		               WHERE r.id = $1 AND m.user_id = $2)`,
		id, userID).Scan(&member); err != nil {
		return nil, err
	}
	if !member {
		return nil, ErrNotFound
	}
	if err := lockRequest(ctx, tx, id, HardwareRequestPending, HardwareRequestApproved); err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(ctx,
		`UPDATE hardware_requests SET status = 'cancelled', pickup_by = NULL WHERE id = $1`, id); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetRequest(ctx, id)
}

// HardwareCheckout is what the desk records when a team picks up.
type HardwareCheckout struct {
	Lines []HardwareLineQuantity
	// LicenseUserID and LicenseSlot are the usual single license. They are
	// ignored when TeamLicenses is given.
	LicenseUserID string
	LicenseSlot   string
	// TeamLicenses is a license per teammate, needed when any item handed
	// over requires the whole team's.
	TeamLicenses []HardwareLicense
	Notes        string
}

// HardwareLicense is one teammate's license and where the desk keeps it.
type HardwareLicense struct {
	UserID string
	Slot   string
}

// Checkout hands over an approved request, lapsed or not, as long as the
// stock is still there. The lines are what actually left the desk, so they can
// differ from the approval; items the team never asked for are added. Handing
// over any item that requires the whole team's licenses needs one from every
// member on the request, so a mixed request can still go out with one license
// for its other items.
func (s *HardwareStore) Checkout(ctx context.Context, id, adminID string, c HardwareCheckout) (*HardwareRequest, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	if err := lockRequest(ctx, tx, id, HardwareRequestApproved); err != nil {
		return nil, err
	}
	if err := checkLicenses(ctx, tx, id, c); err != nil {
		return nil, err
	}
	if err := reserveStock(ctx, tx, id, c.Lines); err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE hardware_request_lines SET checked_out = 0 WHERE request_id = $1`, id); err != nil {
		return nil, err
	}
	for _, l := range c.Lines {
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO hardware_request_lines (request_id, item_id, checked_out) VALUES ($1, $2, $3)
			ON CONFLICT (request_id, item_id) DO UPDATE SET checked_out = EXCLUDED.checked_out
		`, id, l.ItemID, l.Quantity); err != nil {
			return nil, err
		}
	}
	licenseUserID, licenseSlot := c.LicenseUserID, c.LicenseSlot
	if len(c.TeamLicenses) > 0 {
		licenseUserID, licenseSlot = "", ""
		for _, l := range c.TeamLicenses {
			if _, err := tx.ExecContext(ctx, `
				UPDATE hardware_request_members SET license_collected_at = now(), license_slot = $3
				WHERE request_id = $1 AND user_id = $2
			`, id, l.UserID, l.Slot); err != nil {
				return nil, err
			}
		}
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE hardware_requests
		SET status = 'checked_out', checked_out_by = $2, checked_out_at = now(),
		    license_user_id = NULLIF($3, '')::uuid, license_slot = $4, checkout_notes = $5
		WHERE id = $1
	`, id, adminID, licenseUserID, licenseSlot, c.Notes); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetRequest(ctx, id)
}

// checkLicenses refuses a license from anyone not on the request, and a
// checkout of team-license hardware without every member's license.
func checkLicenses(ctx context.Context, tx *sql.Tx, id string, c HardwareCheckout) error {
	rows, err := tx.QueryContext(ctx, `SELECT user_id FROM hardware_request_members WHERE request_id = $1`, id)
	if err != nil {
		return err
	}
	members := map[string]bool{}
	for rows.Next() {
		var userID string
		if err := rows.Scan(&userID); err != nil {
			rows.Close()
			return err
		}
		members[userID] = false
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}

	if len(c.TeamLicenses) == 0 {
		if _, ok := members[c.LicenseUserID]; !ok {
			return ErrHardwareLicenseHolder
		}
		members[c.LicenseUserID] = true
	}
	for _, l := range c.TeamLicenses {
		if _, ok := members[l.UserID]; !ok {
			return ErrHardwareLicenseHolder
		}
		members[l.UserID] = true
	}

	itemIDs := make([]string, 0, len(c.Lines))
	for _, l := range c.Lines {
		if l.Quantity > 0 {
			itemIDs = append(itemIDs, l.ItemID)
		}
	}
	var needsTeam bool
	if err := tx.QueryRowContext(ctx,
		`SELECT EXISTS (SELECT 1 FROM hardware_items WHERE id = ANY($1::uuid[]) AND requires_team_licenses)`,
		itemIDs).Scan(&needsTeam); err != nil {
		return err
	}
	if !needsTeam {
		return nil
	}
	missing := 0
	for _, held := range members {
		if !held {
			missing++
		}
	}
	// A one-person team's single license is the whole team's.
	if missing > 0 {
		return &HardwareTeamLicensesError{Missing: missing}
	}
	return nil
}

// HardwareReturn is what comes back to the desk, possibly in several trips.
type HardwareReturn struct {
	// Lines are units brought back this time, added to what came back before.
	Lines           []HardwareLineQuantity
	LicenseReturned bool
	// TeamLicensesReturned are teammates whose own license was handed back.
	TeamLicensesReturned []string
	// Close ends the request. Lent units still out then count as missing.
	Close bool
	Notes string
}

func (s *HardwareStore) Return(ctx context.Context, id string, ret HardwareReturn) (*HardwareRequest, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	if err := lockRequest(ctx, tx, id, HardwareRequestCheckedOut); err != nil {
		return nil, err
	}
	// The request row is locked above, so reading a line and then adding to
	// it can't interleave with another return of the same request.
	for _, l := range ret.Lines {
		var name string
		var consumable bool
		var outstanding int
		err := tx.QueryRowContext(ctx, `
			SELECT i.name, i.consumable, l.checked_out - l.returned
			FROM hardware_request_lines l
			JOIN hardware_items i ON i.id = l.item_id
			WHERE l.request_id = $1 AND l.item_id = $2 AND l.checked_out > 0
		`, id, l.ItemID).Scan(&name, &consumable, &outstanding)
		switch {
		case errors.Is(err, sql.ErrNoRows):
			return nil, ErrHardwareNotOnRequest
		case err != nil:
			return nil, err
		case consumable:
			return nil, ErrHardwareConsumableReturn
		case l.Quantity > outstanding:
			return nil, &HardwareOverReturnError{Item: name, Outstanding: outstanding}
		}
		if _, err := tx.ExecContext(ctx, `
			UPDATE hardware_request_lines SET returned = returned + $3
			WHERE request_id = $1 AND item_id = $2
		`, id, l.ItemID, l.Quantity); err != nil {
			return nil, err
		}
	}
	if len(ret.TeamLicensesReturned) > 0 {
		if _, err := tx.ExecContext(ctx, `
			UPDATE hardware_request_members SET license_returned_at = COALESCE(license_returned_at, now())
			WHERE request_id = $1 AND user_id = ANY($2::uuid[]) AND license_collected_at IS NOT NULL
		`, id, ret.TeamLicensesReturned); err != nil {
			return nil, err
		}
	}
	if _, err := tx.ExecContext(ctx, `
		UPDATE hardware_requests
		SET license_returned_at = CASE WHEN $2 THEN COALESCE(license_returned_at, now()) ELSE license_returned_at END,
		    status = CASE WHEN $3 THEN 'returned'::hardware_request_status ELSE status END,
		    returned_at = CASE WHEN $3 THEN now() ELSE returned_at END,
		    return_notes = CASE WHEN $4 = '' THEN return_notes ELSE $4 END
		WHERE id = $1
	`, id, ret.LicenseReturned, ret.Close, ret.Notes); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetRequest(ctx, id)
}
