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

	"github.com/jackc/pgx/v5/pgconn"
)

type ApplicationStatus string

const (
	StatusDraft      ApplicationStatus = "draft"
	StatusSubmitted  ApplicationStatus = "submitted"
	StatusAccepted   ApplicationStatus = "accepted"
	StatusRejected   ApplicationStatus = "rejected"
	StatusWaitlisted ApplicationStatus = "waitlisted"
)

// RSVPStatus tracks whether an accepted hacker has claimed or declined their spot
type RSVPStatus string

const (
	RSVPPending   RSVPStatus = "pending"
	RSVPConfirmed RSVPStatus = "confirmed"
	RSVPDeclined  RSVPStatus = "declined"
	// RSVPForfeited is a spot a super admin gave up because the hacker never RSVP'd.
	RSVPForfeited RSVPStatus = "forfeited"
	// RSVPWithdrawn is a confirmed spot the hacker gave back.
	RSVPWithdrawn RSVPStatus = "withdrawn"
)

// TravelStatus tracks the travel reimbursement review state for an application
type TravelStatus string

const (
	TravelNotRequested TravelStatus = "not_requested"
	TravelPending      TravelStatus = "pending"
	TravelApproved     TravelStatus = "approved"
	TravelRejected     TravelStatus = "rejected"
)

// PaginationDirection for bidirectional cursor traversal
type PaginationDirection string

const (
	DirectionForward  PaginationDirection = "forward"
	DirectionBackward PaginationDirection = "backward"
)

// ApplicationSortBy defines the column to sort the application list by
type ApplicationSortBy string

const (
	SortByCreatedAt      ApplicationSortBy = "created_at"
	SortByAcceptVotes    ApplicationSortBy = "accept_votes"
	SortByRejectVotes    ApplicationSortBy = "reject_votes"
	SortByWaitlistVotes  ApplicationSortBy = "waitlist_votes"
	SortByTravelYesVotes ApplicationSortBy = "travel_yes_votes"
)

// ApplicationCursor represents pagination cursor
type ApplicationCursor struct {
	CreatedAt time.Time `json:"c"`
	ID        string    `json:"i"`
	SortVal   *int      `json:"v,omitempty"` // used for vote-column sorting
}

// ApplicationListFilters for query filtering
type ApplicationListFilters struct {
	Status           *ApplicationStatus
	TravelStatus     *TravelStatus
	RSVPStatus       *RSVPStatus
	TravelRSVPStatus *RSVPStatus
	HasReceipts      *bool
	TravelRequested  *bool
	CheckedIn        *bool
	Search           *string
	SortBy           ApplicationSortBy
}

// ApplicationListItem is a lightweight view for admin listing
type ApplicationListItem struct {
	ID                 string            `json:"id"`
	UserID             string            `json:"user_id"`
	Email              string            `json:"email"`
	Status             ApplicationStatus `json:"status"`
	FirstName          *string           `json:"first_name"`
	LastName           *string           `json:"last_name"`
	Phone              *string           `json:"phone"`
	Age                *int16            `json:"age"`
	CountryOfResidence *string           `json:"country_of_residence"`
	Gender             *string           `json:"gender"`
	University         *string           `json:"university"`
	Major              *string           `json:"major"`
	LevelOfStudy       *string           `json:"level_of_study"`
	HackathonsAttended *int16            `json:"hackathons_attended"`
	SubmittedAt        *time.Time        `json:"submitted_at"`
	CreatedAt          time.Time         `json:"created_at"`
	UpdatedAt          time.Time         `json:"updated_at"`
	AcceptVotes        int               `json:"accept_votes"`
	RejectVotes        int               `json:"reject_votes"`
	WaitlistVotes      int               `json:"waitlist_votes"`
	ReviewsAssigned    int               `json:"reviews_assigned"`
	ReviewsCompleted   int               `json:"reviews_completed"`
	AIAssessment
	HasResume                 bool         `json:"has_resume"`
	MealGroup                 *string      `json:"meal_group"`
	Points                    int          `json:"points"`
	TravelStatus              TravelStatus `json:"travel_status"`
	TravelYesVotes            int          `json:"travel_yes_votes"`
	TravelNoVotes             int          `json:"travel_no_votes"`
	TravelApprovedAmountCents *int64       `json:"travel_approved_amount_cents"`
	// RSVPStatus and TravelRSVPStatus let the review UI tell whether the hacker
	// has already acted on a one-shot RSVP, which pins the travel decision.
	RSVPStatus               RSVPStatus `json:"rsvp_status"`
	TravelRSVPStatus         RSVPStatus `json:"travel_rsvp_status"`
	RSVPSubmittedAt          *time.Time `json:"rsvp_submitted_at"`
	TravelRSVPSubmittedAt    *time.Time `json:"travel_rsvp_submitted_at"`
	ReceiptCount             int        `json:"receipt_count"`
	EstimatedTravelCostCents *int64     `json:"estimated_travel_cost_cents"`
	// CheckedInAt is the first check-in scan, nil until the hacker arrives.
	CheckedInAt *time.Time `json:"checked_in_at"`
	// ReleasedStatus is the decision the hacker can see; nil until a decision
	// release covers the application. A status that differs from it is an
	// unreleased change.
	ReleasedStatus *ApplicationStatus `json:"released_status"`
}

// ApplicationListResult contains paginated results
type ApplicationListResult struct {
	Applications []ApplicationListItem `json:"applications"`
	NextCursor   *string               `json:"next_cursor,omitempty"`
	PrevCursor   *string               `json:"prev_cursor,omitempty"`
	HasMore      bool                  `json:"has_more"`
}

// ApplicationStats contains aggregated stats for all applications
type ApplicationStats struct {
	TotalApplications int64   `json:"total_applications"`
	Submitted         int64   `json:"submitted"`
	Accepted          int64   `json:"accepted"`
	Rejected          int64   `json:"rejected"`
	Waitlisted        int64   `json:"waitlisted"`
	Draft             int64   `json:"draft"`
	AcceptanceRate    float64 `json:"acceptance_rate"`
	// RSVP and attendance counts. RSVP counts cover accepted applications only;
	// CheckedIn counts everyone with a check-in scan, walk-ins included, and
	// NoShows is accepted + RSVP confirmed + never checked in.
	RSVPPending   int64 `json:"rsvp_pending"`
	RSVPConfirmed int64 `json:"rsvp_confirmed"`
	RSVPDeclined  int64 `json:"rsvp_declined"`
	RSVPForfeited int64 `json:"rsvp_forfeited"`
	RSVPWithdrawn int64 `json:"rsvp_withdrawn"`
	CheckedIn     int64 `json:"checked_in"`
	NoShows       int64 `json:"no_shows"`
}

// ApplicationTimelinePoint is one calendar day of application activity.
// Started counts applications created that day (a draft is created on the
// hacker's first visit to the apply page); Submitted counts first submissions.
type ApplicationTimelinePoint struct {
	Date      string `json:"date"` // YYYY-MM-DD in the requested time zone
	Started   int64  `json:"started"`
	Submitted int64  `json:"submitted"`
}

// EventTimelinePoint is one clock hour of scan activity during the event.
// CheckIns counts scans of a check_in-category type; OtherScans counts the
// rest (meals, workshops, swag).
type EventTimelinePoint struct {
	Hour       string `json:"hour"` // YYYY-MM-DDTHH in the requested time zone
	CheckIns   int64  `json:"check_ins"`
	OtherScans int64  `json:"other_scans"`
}

// ErrInvalidTimezone is returned when Postgres does not recognize the
// time zone name used to bucket the timeline.
var ErrInvalidTimezone = errors.New("invalid time zone")

// FormOperationsStats is the super-admin operational view of the three
// participant forms. Counts use people rather than files unless the field name
// explicitly says ReceiptFiles.
type FormOperationsStats struct {
	Applications ApplicationFormStats `json:"applications"`
	RSVP         RSVPFormStats        `json:"rsvp"`
	Travel       TravelFormStats      `json:"travel"`
	Attendance   AttendanceStats      `json:"attendance"`
}

type ApplicationFormStats struct {
	Started          int64      `json:"started"`
	Drafts           int64      `json:"drafts"`
	Submitted        int64      `json:"submitted"`
	AwaitingDecision int64      `json:"awaiting_decision"`
	Accepted         int64      `json:"accepted"`
	Rejected         int64      `json:"rejected"`
	Waitlisted       int64      `json:"waitlisted"`
	CompletionRate   float64    `json:"completion_rate"`
	LatestSubmission *time.Time `json:"latest_submission"`
}

type RSVPFormStats struct {
	Eligible       int64      `json:"eligible"`
	Pending        int64      `json:"pending"`
	Confirmed      int64      `json:"confirmed"`
	Declined       int64      `json:"declined"`
	ResponseRate   float64    `json:"response_rate"`
	LatestResponse *time.Time `json:"latest_response"`
}

// AttendanceStats joins the RSVP funnel to check-in scans: who said they would
// come, who actually did, and who came in without an RSVP (promoted walk-ins,
// or anyone let in while check_in_requires_rsvp was off).
type AttendanceStats struct {
	CheckedIn            int64      `json:"checked_in"`
	CheckedInConfirmed   int64      `json:"checked_in_confirmed"`
	CheckedInWithoutRSVP int64      `json:"checked_in_without_rsvp"`
	NoShows              int64      `json:"no_shows"`
	ShowRate             float64    `json:"show_rate"`
	LatestCheckIn        *time.Time `json:"latest_check_in"`
}

type TravelFormStats struct {
	Requested                  int64      `json:"requested"`
	DecisionPending            int64      `json:"decision_pending"`
	Approved                   int64      `json:"approved"`
	Rejected                   int64      `json:"rejected"`
	FormEligible               int64      `json:"form_eligible"`
	FormPending                int64      `json:"form_pending"`
	FormSubmitted              int64      `json:"form_submitted"`
	FormDeclined               int64      `json:"form_declined"`
	PeopleWithReceipts         int64      `json:"people_with_receipts"`
	ReceiptFiles               int64      `json:"receipt_files"`
	RequestedEstimateCents     int64      `json:"requested_estimate_cents"`
	ApprovedAmountCents        int64      `json:"approved_amount_cents"`
	LatestTravelFormSubmission *time.Time `json:"latest_travel_form_submission"`
}

// EncodeCursor creates a base64-encoded cursor string for created_at sorting
func EncodeCursor(createdAt time.Time, id string) string {
	cursor := ApplicationCursor{CreatedAt: createdAt, ID: id}
	data, _ := json.Marshal(cursor)
	return base64.URLEncoding.EncodeToString(data)
}

// EncodeSortCursor creates a base64-encoded cursor string for vote-column sorting
func EncodeSortCursor(sortVal int, id string) string {
	cursor := ApplicationCursor{ID: id, SortVal: &sortVal}
	data, _ := json.Marshal(cursor)
	return base64.URLEncoding.EncodeToString(data)
}

// DecodeCursor parses a base64-encoded cursor string
func DecodeCursor(encoded string) (*ApplicationCursor, error) {
	data, err := base64.URLEncoding.DecodeString(encoded)
	if err != nil {
		return nil, fmt.Errorf("invalid cursor encoding")
	}
	var cursor ApplicationCursor
	if err := json.Unmarshal(data, &cursor); err != nil {
		return nil, fmt.Errorf("invalid cursor format")
	}
	// Valid if either (CreatedAt + ID) or (SortVal + ID)
	if cursor.ID == "" {
		return nil, fmt.Errorf("invalid cursor: missing id")
	}
	if cursor.CreatedAt.IsZero() && cursor.SortVal == nil {
		return nil, fmt.Errorf("invalid cursor: missing sort value")
	}
	return &cursor, nil
}

type Application struct {
	ID     string            `json:"id"`
	UserID string            `json:"user_id"`
	Status ApplicationStatus `json:"status"`

	Responses  json.RawMessage `json:"responses"`
	ResumePath *string         `json:"resume_path"`
	AIAssessment

	AcceptVotes      int `json:"accept_votes"`
	RejectVotes      int `json:"reject_votes"`
	WaitlistVotes    int `json:"waitlist_votes"`
	ReviewsAssigned  int `json:"reviews_assigned"`
	ReviewsCompleted int `json:"reviews_completed"`

	SubmittedAt *time.Time `json:"submitted_at"`
	CreatedAt   time.Time  `json:"created_at"`
	UpdatedAt   time.Time  `json:"updated_at"`
	MealGroup   *string    `json:"meal_group"`

	RSVPStatus      RSVPStatus      `json:"rsvp_status"`
	RSVPResponses   json.RawMessage `json:"rsvp_responses" swaggertype:"object"`
	RSVPSubmittedAt *time.Time      `json:"rsvp_submitted_at"`

	TravelStatus              TravelStatus `json:"travel_status"`
	TravelYesVotes            int          `json:"travel_yes_votes"`
	TravelNoVotes             int          `json:"travel_no_votes"`
	TravelApprovedAmountCents *int64       `json:"travel_approved_amount_cents"`

	TravelRSVPStatus      RSVPStatus      `json:"travel_rsvp_status"`
	TravelRSVPResponses   json.RawMessage `json:"travel_rsvp_responses" swaggertype:"object"`
	TravelRSVPSubmittedAt *time.Time      `json:"travel_rsvp_submitted_at"`
	TravelReceiptPaths    StringArray     `json:"travel_receipt_paths" swaggertype:"array,string"`

	// The decision the hacker can see, copied from the fields above by the last
	// decision release that covered the application. Nil until one has; the
	// travel fields stay nil while travel is undecided. Hacker endpoints
	// replace the live fields with these and then drop them.
	ReleasedStatus            *ApplicationStatus `json:"released_status,omitempty"`
	ReleasedTravelStatus      *TravelStatus      `json:"released_travel_status,omitempty"`
	ReleasedTravelAmountCents *int64             `json:"released_travel_amount_cents,omitempty"`
	DecisionReleasedAt        *time.Time         `json:"decision_released_at,omitempty"`
}

type ApplicationsStore struct {
	db *sql.DB
}

// applicationSelectCols is the standard SELECT for loading a full Application
// checkInScanTypesSQL selects the names of every scan type in the check_in
// category. Scan types are admin-configurable JSON in the scan_types setting,
// so the set is resolved in SQL rather than hardcoding "check_in". Inactive
// types still count: deactivating a type does not undo the scans it recorded,
// and the scan handler's HasCheckIn gate counts them the same way. It reads
// the query's own hackathon, so the query must bind @hackathon_id, and so must
// the scans it filters.
const checkInScanTypesSQL = `
	SELECT st->>'name'
	FROM settings, jsonb_array_elements(settings.value) AS st
	WHERE settings.key = 'scan_types' AND settings.hackathon_id = @hackathon_id AND st->>'category' = 'check_in'`

const applicationSelectCols = `
	id, user_id, status, responses, resume_path, ai_score, ai_verdict, ai_class_human, ai_class_ai, ai_class_ai_edited, ai_class_humanized,
	accept_votes, reject_votes, waitlist_votes, reviews_assigned, reviews_completed,
	submitted_at, created_at, updated_at, meal_group,
	rsvp_status, rsvp_responses, rsvp_submitted_at,
	travel_status, travel_yes_votes, travel_no_votes, travel_approved_amount_cents,
	travel_rsvp_status, travel_rsvp_responses, travel_rsvp_submitted_at, travel_receipt_paths,
	released_status, released_travel_status, released_travel_amount_cents, decision_released_at`

// scanApplication scans a row into an Application struct
func scanApplication(row interface{ Scan(dest ...any) error }, app *Application) error {
	return row.Scan(
		&app.ID, &app.UserID, &app.Status, &app.Responses, &app.ResumePath, &app.AIScore, &app.Verdict, &app.Classes.Human, &app.Classes.AI, &app.Classes.AIEdited, &app.Classes.Humanized,
		&app.AcceptVotes, &app.RejectVotes, &app.WaitlistVotes, &app.ReviewsAssigned, &app.ReviewsCompleted,
		&app.SubmittedAt, &app.CreatedAt, &app.UpdatedAt, &app.MealGroup,
		&app.RSVPStatus, &app.RSVPResponses, &app.RSVPSubmittedAt,
		&app.TravelStatus, &app.TravelYesVotes, &app.TravelNoVotes, &app.TravelApprovedAmountCents,
		&app.TravelRSVPStatus, &app.TravelRSVPResponses, &app.TravelRSVPSubmittedAt, &app.TravelReceiptPaths,
		&app.ReleasedStatus, &app.ReleasedTravelStatus, &app.ReleasedTravelAmountCents, &app.DecisionReleasedAt,
	)
}

func (s *ApplicationsStore) GetByID(ctx context.Context, id string) (*Application, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query, args, err := bindHackathon(ctx, s.db,
		`SELECT `+applicationSelectCols+` FROM applications WHERE id = $1 AND hackathon_id = @hackathon_id`, id)
	if err != nil {
		return nil, err
	}

	var app Application
	err = scanApplication(s.db.QueryRowContext(ctx, query, args...), &app)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}

	return &app, nil
}

func (s *ApplicationsStore) GetByUserID(ctx context.Context, userID string) (*Application, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query, args, err := bindHackathon(ctx, s.db,
		`SELECT `+applicationSelectCols+` FROM applications WHERE user_id = $1 AND hackathon_id = @hackathon_id`, userID)
	if err != nil {
		return nil, err
	}

	var app Application
	err = scanApplication(s.db.QueryRowContext(ctx, query, args...), &app)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}

	return &app, nil
}

func (s *ApplicationsStore) Create(ctx context.Context, app *Application) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	// A referral code recorded at sign-in (see RecordPending) is claimed here,
	// in the same statement, so it is consumed exactly when the application is
	// born. An existing application fails the whole statement and leaves it
	// pending; an expired code, or another hackathon's, is deleted uncredited.
	query, args, err := bindHackathon(ctx, s.db, `
		WITH claimed AS (
			DELETE FROM pending_referrals p
			USING users u
			WHERE u.id = $1 AND p.email = u.email
			RETURNING p.referral_id, p.created_at
		)
		INSERT INTO applications (hackathon_id, user_id, referral_id)
		VALUES (@hackathon_id, $1, COALESCE(
			(SELECT c.referral_id FROM claimed c JOIN referrals r ON r.id = c.referral_id
			 WHERE c.created_at > $2 AND r.hackathon_id = @hackathon_id),
			-- Until users.referral_id goes: an account the previous release
			-- credited when it signed up.
			(SELECT r.id FROM users u JOIN referrals r ON r.id = u.referral_id
			 WHERE u.id = $1 AND r.hackathon_id = @hackathon_id)))
		RETURNING id, status, responses, created_at, updated_at, rsvp_status, rsvp_responses, travel_status, travel_rsvp_status, travel_rsvp_responses
	`, app.UserID, time.Now().Add(-pendingReferralTTL))
	if err != nil {
		return err
	}

	err = s.db.QueryRowContext(ctx, query, args...).Scan(
		&app.ID, &app.Status, &app.Responses,
		&app.CreatedAt, &app.UpdatedAt,
		&app.RSVPStatus, &app.RSVPResponses,
		&app.TravelStatus,
		&app.TravelRSVPStatus, &app.TravelRSVPResponses,
	)
	if err != nil {
		if isUniqueViolation(err) {
			return ErrConflict
		}
		return err
	}

	return nil
}

func (s *ApplicationsStore) Update(ctx context.Context, app *Application) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		UPDATE applications SET
			responses = $2,
			resume_path = $3
		WHERE id = $1 AND hackathon_id = @hackathon_id
		RETURNING updated_at
	`
	query, args, err := bindHackathon(ctx, s.db, query, app.ID, app.Responses, app.ResumePath)
	if err != nil {
		return err
	}

	err = s.db.QueryRowContext(ctx, query, args...).Scan(&app.UpdatedAt)

	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		}
		return err
	}
	return nil
}

// Submit finalizes a draft application. travelOptInFieldID names the schema
// checkbox that opts the applicant into travel reimbursement review; it is
// passed in rather than hard-coded because super admins can edit the schema.
// An empty ID (no such field in the schema) means no one requests travel.
//
// A super admin can reopen a submitted application as a draft, so a submit can
// be a resubmit: it keeps the original submitted_at (review order and priority
// key off it) and any travel decision already made.
func (s *ApplicationsStore) Submit(ctx context.Context, app *Application, travelOptInFieldID string) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		UPDATE applications
		SET status = 'submitted', submitted_at = COALESCE(submitted_at, NOW()),
		    travel_status = CASE
		        WHEN travel_status IN ('approved', 'rejected') THEN travel_status
		        WHEN $2::text != '' AND responses->($2::text) = 'true'::jsonb THEN 'pending'::travel_status
		        ELSE 'not_requested'::travel_status
		    END
		WHERE id = $1 AND hackathon_id = @hackathon_id AND status = 'draft'
		RETURNING status, submitted_at, updated_at, travel_status
	`
	query, args, err := bindHackathon(ctx, s.db, query, app.ID, travelOptInFieldID)
	if err != nil {
		return err
	}

	err = s.db.QueryRowContext(ctx, query, args...).Scan(
		&app.Status, &app.SubmittedAt, &app.UpdatedAt, &app.TravelStatus,
	)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrConflict // Already submitted or not found
		}
		return err
	}
	return nil
}

// SubmitRSVP records the hacker's one-shot RSVP decision. The WHERE clause
// enforces the state machine in SQL: only applications both accepted and
// released as accepted, with a pending RSVP, can transition, so concurrent
// submits, or an acceptance changed since its release, resolve to ErrConflict.
func (s *ApplicationsStore) SubmitRSVP(ctx context.Context, app *Application) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		UPDATE applications
		SET rsvp_status = $2, rsvp_responses = $3, rsvp_submitted_at = NOW()
		WHERE id = $1 AND hackathon_id = @hackathon_id
		  AND status = 'accepted' AND released_status = 'accepted' AND rsvp_status = 'pending'
		RETURNING rsvp_status, rsvp_responses, rsvp_submitted_at, updated_at
	`
	query, args, err := bindHackathon(ctx, s.db, query, app.ID, app.RSVPStatus, app.RSVPResponses)
	if err != nil {
		return err
	}

	err = s.db.QueryRowContext(ctx, query, args...).Scan(
		&app.RSVPStatus, &app.RSVPResponses, &app.RSVPSubmittedAt, &app.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrConflict // Already RSVP'd or not accepted
		}
		return err
	}
	return nil
}

// WithdrawRSVP gives back a confirmed spot. The answers and submitted time
// stay for the record; only a hacker who has not checked in can withdraw.
func (s *ApplicationsStore) WithdrawRSVP(ctx context.Context, app *Application) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		UPDATE applications
		SET rsvp_status = 'withdrawn', updated_at = NOW()
		WHERE id = $1 AND hackathon_id = @hackathon_id AND status = 'accepted' AND rsvp_status = 'confirmed'
		  AND NOT EXISTS (
			SELECT 1 FROM scans
			WHERE user_id = applications.user_id AND hackathon_id = applications.hackathon_id
			  AND scan_type IN (` + checkInScanTypesSQL + `)
		  )
		RETURNING rsvp_status, updated_at
	`

	query, args, err := bindHackathon(ctx, s.db, query, app.ID)
	if err != nil {
		return err
	}

	err = s.db.QueryRowContext(ctx, query, args...).Scan(&app.RSVPStatus, &app.UpdatedAt)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrConflict // Not confirmed, or already checked in
		}
		return err
	}
	return nil
}

// ForfeitPendingRSVPs gives up the spots of the listed hackers who never
// RSVP'd. Only released acceptances with a pending RSVP change, so a hacker
// who RSVPs at the same moment keeps their spot. Returns how many changed.
func (s *ApplicationsStore) ForfeitPendingRSVPs(ctx context.Context, ids []string) (int64, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		UPDATE applications
		SET rsvp_status = 'forfeited', updated_at = NOW()
		WHERE id = ANY($1::uuid[]) AND hackathon_id = @hackathon_id
		  AND status = 'accepted' AND released_status = 'accepted' AND rsvp_status = 'pending'
	`
	query, args, err := bindHackathon(ctx, s.db, query, ids)
	if err != nil {
		return 0, err
	}

	res, err := s.db.ExecContext(ctx, query, args...)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

// Admit is the super admin's door bypass: whatever userID's application said,
// it becomes an accepted, released, RSVP-confirmed one, and any walk-in queue
// entry is marked promoted. The caller records the check-in scan.
func (s *ApplicationsStore) Admit(ctx context.Context, userID, admittedBy string) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	// decision_release_id is cleared so undoing an earlier release can't take
	// the acceptance back.
	hid, err := hackathonID(ctx, tx)
	if err != nil {
		return err
	}

	if _, err := tx.ExecContext(ctx, `
		INSERT INTO applications (hackathon_id, user_id, status, submitted_at, responses,
		                          released_status, decision_released_at, rsvp_status, rsvp_submitted_at)
		VALUES ($2, $1, 'accepted', NOW(), '{}', 'accepted', NOW(), 'confirmed', NOW())
		ON CONFLICT (hackathon_id, user_id) DO UPDATE
		SET status = 'accepted',
		    submitted_at = COALESCE(applications.submitted_at, NOW()),
		    released_status = 'accepted',
		    decision_release_id = NULL,
		    decision_released_at = NOW(),
		    rsvp_status = 'confirmed',
		    rsvp_submitted_at = COALESCE(applications.rsvp_submitted_at, NOW()),
		    updated_at = NOW()
	`, userID, hid); err != nil {
		return err
	}

	if _, err := tx.ExecContext(ctx, `
		UPDATE walk_ins SET promoted_at = NOW(), promoted_by = $2
		WHERE user_id = $1 AND hackathon_id = $3 AND promoted_at IS NULL
	`, userID, admittedBy, hid); err != nil {
		return err
	}

	return tx.Commit()
}

// SubmitTravelRSVP records the hacker's one-shot travel RSVP (proof of travel).
// The WHERE clause enforces the state machine in SQL: only accepted hackers who
// claimed their spot and have approved travel, released as approved, with a
// pending travel RSVP can
// transition, so concurrent submits resolve to ErrConflict.
func (s *ApplicationsStore) SubmitTravelRSVP(ctx context.Context, app *Application) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		UPDATE applications
		SET travel_rsvp_status = $2, travel_rsvp_responses = $3, travel_receipt_paths = $4, travel_rsvp_submitted_at = NOW()
		WHERE id = $1 AND hackathon_id = @hackathon_id AND status = 'accepted' AND rsvp_status = 'confirmed'
		  AND travel_status = 'approved' AND released_travel_status = 'approved'
		  AND travel_rsvp_status = 'pending'
		RETURNING travel_rsvp_status, travel_rsvp_responses, travel_receipt_paths, travel_rsvp_submitted_at, updated_at
	`
	query, args, err := bindHackathon(ctx, s.db, query, app.ID, app.TravelRSVPStatus, app.TravelRSVPResponses, app.TravelReceiptPaths)
	if err != nil {
		return err
	}

	err = s.db.QueryRowContext(ctx, query, args...).Scan(
		&app.TravelRSVPStatus, &app.TravelRSVPResponses, &app.TravelReceiptPaths, &app.TravelRSVPSubmittedAt, &app.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrConflict // Already submitted or not eligible
		}
		return err
	}
	return nil
}

// sortColumnName returns the SQL column name for a given sort key.
// Only whitelisted values are accepted to prevent SQL injection.
func sortColumnName(sortBy ApplicationSortBy) string {
	switch sortBy {
	case SortByAcceptVotes:
		return "a.accept_votes"
	case SortByRejectVotes:
		return "a.reject_votes"
	case SortByWaitlistVotes:
		return "a.waitlist_votes"
	case SortByTravelYesVotes:
		return "a.travel_yes_votes"
	default:
		return "a.created_at"
	}
}

// isVoteSort returns true if sorting by a vote column instead of created_at
func isVoteSort(sortBy ApplicationSortBy) bool {
	switch sortBy {
	case SortByAcceptVotes, SortByRejectVotes, SortByWaitlistVotes, SortByTravelYesVotes:
		return true
	default:
		return false
	}
}

// getVoteVal extracts the vote count from an ApplicationListItem based on the sort column
func getVoteVal(item ApplicationListItem, sortBy ApplicationSortBy) int {
	switch sortBy {
	case SortByAcceptVotes:
		return item.AcceptVotes
	case SortByRejectVotes:
		return item.RejectVotes
	case SortByWaitlistVotes:
		return item.WaitlistVotes
	case SortByTravelYesVotes:
		return item.TravelYesVotes
	default:
		return 0
	}
}

// Cursor pagination for applications
func (s *ApplicationsStore) List(
	ctx context.Context,
	filters ApplicationListFilters,
	cursor *ApplicationCursor,
	direction PaginationDirection,
	limit int,
) (*ApplicationListResult, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	// default 50, max 100
	if limit <= 0 {
		limit = 50
	}
	if limit > 100 {
		limit = 100
	}

	sortBy := filters.SortBy
	if sortBy == "" {
		sortBy = SortByCreatedAt
	}
	voteSort := isVoteSort(sortBy)
	col := sortColumnName(sortBy)

	var searchParam *string
	if filters.Search != nil {
		searchParam = filters.Search
	}

	// responses is free-text JSONB, so a hacker can store any string in a
	// numeric field. A bare ::smallint cast makes one out-of-range value fail
	// the whole query and 500 the list for every admin, so only values that
	// provably fit are cast; anything else reads as NULL.
	selectCols := `
		SELECT a.id, a.user_id, u.email, a.status,
		       a.responses->>'first_name' AS first_name,
		       a.responses->>'last_name' AS last_name,
		       a.responses->>'phone' AS phone,
		       CASE WHEN a.responses->>'age' ~ '^[0-9]{1,3}$'
		            THEN (a.responses->>'age')::smallint END AS age,
		       a.responses->>'country_of_residence' AS country_of_residence,
		       a.responses->>'gender' AS gender,
		       a.responses->>'university' AS university,
		       a.responses->>'major' AS major,
		       a.responses->>'level_of_study' AS level_of_study,
		       CASE WHEN a.responses->>'hackathons_attended' ~ '^[0-9]{1,4}$'
		            THEN (a.responses->>'hackathons_attended')::smallint END AS hackathons_attended,
		       a.submitted_at, a.created_at, a.updated_at,
		       a.accept_votes, a.reject_votes, a.waitlist_votes, a.reviews_assigned, a.reviews_completed, a.ai_score, a.ai_verdict, a.ai_class_human, a.ai_class_ai, a.ai_class_ai_edited, a.ai_class_humanized,
		       a.resume_path IS NOT NULL AS has_resume, a.meal_group,
		       (SELECT COALESCE(SUM(s.points), 0) FROM scans s WHERE s.user_id = a.user_id AND s.hackathon_id = a.hackathon_id) AS points,
		       a.travel_status, a.travel_yes_votes, a.travel_no_votes, a.travel_approved_amount_cents,
		       a.rsvp_status, a.travel_rsvp_status,
		       a.rsvp_submitted_at, a.travel_rsvp_submitted_at,
		       CARDINALITY(a.travel_receipt_paths) AS receipt_count,
		       a.travel_estimated_cost_cents AS estimated_travel_cost_cents,
		       (SELECT MIN(s.scanned_at) FROM scans s
		        WHERE s.user_id = a.user_id AND s.hackathon_id = a.hackathon_id
		          AND s.scan_type IN (` + checkInScanTypesSQL + `)) AS checked_in_at,
		       a.released_status
		FROM applications a
		INNER JOIN users u ON a.user_id = u.id`

	// Each predicate is appended only when the caller actually set it. The old
	// shape ran every filter as ($6::travel_status IS NULL OR a.travel_status = $6),
	// which Postgres can only fold away while it is still building custom plans --
	// once a cached statement settles on a generic plan the OR stops being an
	// index condition and the partial indexes on these columns go unused.
	conds := make([]string, 0, 8)
	args := make([]any, 0, 10)

	// param binds a value and returns the placeholder that refers to it, so the
	// numbering stays correct however many filters are present.
	param := func(v any) string {
		args = append(args, v)
		return fmt.Sprintf("$%d", len(args))
	}

	hid, err := hackathonID(ctx, s.db)
	if err != nil {
		return nil, err
	}
	conds = append(conds, "a.hackathon_id = "+param(hid))

	if filters.Status != nil {
		conds = append(conds, "a.status = "+param(*filters.Status)+"::application_status")
	}

	// A backward page walks ASC from the cursor and is reversed after scanning.
	asc := direction == DirectionBackward && cursor != nil

	cmp := "<"
	if asc {
		cmp = ">"
	}
	if cursor != nil {
		if voteSort {
			// Vote-column sorting pages on (sort_val, id); an older cursor
			// minted before a vote sort was picked has no sort value.
			if cursor.SortVal != nil {
				conds = append(conds, fmt.Sprintf("(%s, a.id) %s (%s, %s::uuid)",
					col, cmp, param(*cursor.SortVal), param(cursor.ID)))
			}
		} else {
			conds = append(conds, fmt.Sprintf("(a.created_at, a.id) %s (%s, %s::uuid)",
				cmp, param(cursor.CreatedAt), param(cursor.ID)))
		}
	}

	if searchParam != nil {
		p := param(*searchParam) + "::text"
		conds = append(conds, fmt.Sprintf(`(
			    u.email ILIKE '%%' || %s || '%%'
			    OR a.responses->>'first_name' ILIKE '%%' || %s || '%%'
			    OR a.responses->>'last_name' ILIKE '%%' || %s || '%%'
			)`, p, p, p))
	}

	if filters.TravelStatus != nil {
		conds = append(conds, "a.travel_status = "+param(*filters.TravelStatus)+"::travel_status")
	}
	if filters.RSVPStatus != nil {
		conds = append(conds, "a.rsvp_status = "+param(*filters.RSVPStatus)+"::rsvp_status")
	}
	if filters.TravelRSVPStatus != nil {
		conds = append(conds, "a.travel_rsvp_status = "+param(*filters.TravelRSVPStatus)+"::rsvp_status")
	}
	// The receipt and travel-requested filters become literal predicates rather
	// than bound booleans: written this way, travel_status != 'not_requested'
	// matches idx_applications_travel_status's own predicate exactly.
	if filters.HasReceipts != nil {
		if *filters.HasReceipts {
			conds = append(conds, "CARDINALITY(a.travel_receipt_paths) > 0")
		} else {
			conds = append(conds, "CARDINALITY(a.travel_receipt_paths) = 0")
		}
	}
	if filters.TravelRequested != nil {
		if *filters.TravelRequested {
			conds = append(conds, "a.travel_status != 'not_requested'")
		} else {
			conds = append(conds, "a.travel_status = 'not_requested'")
		}
	}
	if filters.CheckedIn != nil {
		checkedIn := `EXISTS (SELECT 1 FROM scans s
			WHERE s.user_id = a.user_id AND s.hackathon_id = a.hackathon_id
			  AND s.scan_type IN (` + checkInScanTypesSQL + `))`
		if *filters.CheckedIn {
			conds = append(conds, checkedIn)
		} else {
			conds = append(conds, "NOT "+checkedIn)
		}
	}

	where := "WHERE " + strings.Join(conds, "\n\t\t\t  AND ")

	orderDir := "DESC"
	if asc {
		orderDir = "ASC"
	}

	// Fetch limit+1 to determine hasMore
	queryLimit := limit + 1

	query := fmt.Sprintf(`%s
			%s
			ORDER BY %s %s, a.id %s
			LIMIT %s`, selectCols, where, col, orderDir, orderDir, param(queryLimit))

	rows, err := scoped(s.db).QueryContext(ctx, query, args...)

	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := make([]ApplicationListItem, 0, limit)
	for rows.Next() {
		var item ApplicationListItem
		if err := rows.Scan(
			&item.ID, &item.UserID, &item.Email, &item.Status,
			&item.FirstName, &item.LastName, &item.Phone, &item.Age,
			&item.CountryOfResidence, &item.Gender,
			&item.University, &item.Major, &item.LevelOfStudy,
			&item.HackathonsAttended,
			&item.SubmittedAt, &item.CreatedAt, &item.UpdatedAt,
			&item.AcceptVotes, &item.RejectVotes, &item.WaitlistVotes, &item.ReviewsAssigned, &item.ReviewsCompleted, &item.AIScore, &item.Verdict, &item.Classes.Human, &item.Classes.AI, &item.Classes.AIEdited, &item.Classes.Humanized,
			&item.HasResume, &item.MealGroup, &item.Points,
			&item.TravelStatus, &item.TravelYesVotes, &item.TravelNoVotes, &item.TravelApprovedAmountCents,
			&item.RSVPStatus, &item.TravelRSVPStatus,
			&item.RSVPSubmittedAt, &item.TravelRSVPSubmittedAt,
			&item.ReceiptCount, &item.EstimatedTravelCostCents,
			&item.CheckedInAt, &item.ReleasedStatus,
		); err != nil {
			return nil, err
		}
		items = append(items, item)
	}

	if err := rows.Err(); err != nil {
		return nil, err
	}

	hasMore := len(items) > limit
	if hasMore {
		items = items[:limit]
	}

	// Reverse if backward direction
	if direction == DirectionBackward {
		for i, j := 0, len(items)-1; i < j; i, j = i+1, j-1 {
			items[i], items[j] = items[j], items[i]
		}
	}

	result := &ApplicationListResult{
		Applications: items,
		HasMore:      hasMore,
	}

	// Generate cursors
	if len(items) > 0 {
		if direction == DirectionBackward {
			lastItem := items[len(items)-1]
			nc := s.encodeCursorForItem(lastItem, sortBy, voteSort)
			result.NextCursor = &nc

			if hasMore {
				firstItem := items[0]
				pc := s.encodeCursorForItem(firstItem, sortBy, voteSort)
				result.PrevCursor = &pc
			}
		} else {
			if hasMore {
				lastItem := items[len(items)-1]
				nc := s.encodeCursorForItem(lastItem, sortBy, voteSort)
				result.NextCursor = &nc
			}

			if cursor != nil {
				firstItem := items[0]
				pc := s.encodeCursorForItem(firstItem, sortBy, voteSort)
				result.PrevCursor = &pc
			}
		}
	}

	return result, nil
}

func (s *ApplicationsStore) encodeCursorForItem(item ApplicationListItem, sortBy ApplicationSortBy, voteSort bool) string {
	if voteSort {
		return EncodeSortCursor(getVoteVal(item, sortBy), item.ID)
	}
	return EncodeCursor(item.CreatedAt, item.ID)
}

// SetStatus sets an application's status. A new decision waits for the next
// decision release to reach the hacker. Moving back to an undecided status
// (draft or submitted) also drops the decision they could see, straight away:
// releases only publish decisions, so none would ever take it back, and a
// reopened draft is meant for the hacker to act on now.
func (s *ApplicationsStore) SetStatus(ctx context.Context, id string, status ApplicationStatus) (*Application, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		UPDATE applications
		SET status = $2, updated_at = NOW(),
		    released_status = CASE WHEN $2::application_status IN ('draft', 'submitted') THEN NULL ELSE released_status END,
		    released_travel_status = CASE WHEN $2::application_status IN ('draft', 'submitted') THEN NULL ELSE released_travel_status END,
		    released_travel_amount_cents = CASE WHEN $2::application_status IN ('draft', 'submitted') THEN NULL ELSE released_travel_amount_cents END,
		    decision_release_id = CASE WHEN $2::application_status IN ('draft', 'submitted') THEN NULL ELSE decision_release_id END,
		    decision_released_at = CASE WHEN $2::application_status IN ('draft', 'submitted') THEN NULL ELSE decision_released_at END
		WHERE id = $1 AND hackathon_id = @hackathon_id
		RETURNING ` + applicationSelectCols
	query, args, err := bindHackathon(ctx, s.db, query, id, status)
	if err != nil {
		return nil, err
	}

	var app Application
	err = scanApplication(s.db.QueryRowContext(ctx, query, args...), &app)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}

	return &app, nil
}

// SetRSVPStatus is a super admin's override of the hacker's RSVP. The answers
// are kept; a claimed or declined spot gets a submission time if it has none.
// Returning to pending goes through ResetRSVP, which clears the answers.
func (s *ApplicationsStore) SetRSVPStatus(ctx context.Context, id string, status RSVPStatus) (*Application, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		UPDATE applications
		SET rsvp_status = $2,
		    rsvp_submitted_at = CASE WHEN $2::rsvp_status IN ('confirmed', 'declined')
		        THEN COALESCE(rsvp_submitted_at, NOW()) ELSE rsvp_submitted_at END,
		    updated_at = NOW()
		WHERE id = $1 AND hackathon_id = @hackathon_id
		RETURNING ` + applicationSelectCols
	query, args, err := bindHackathon(ctx, s.db, query, id, status)
	if err != nil {
		return nil, err
	}

	var app Application
	if err := scanApplication(s.db.QueryRowContext(ctx, query, args...), &app); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	return &app, nil
}

// ReleaseDecision shows one application's current decision to its hacker now,
// outside a batch release. Like Admit it clears decision_release_id, so undoing
// an earlier release can't take it back. ErrConflict when the status is not a
// decision (draft or submitted), ErrNotFound when there is no such application.
func (s *ApplicationsStore) ReleaseDecision(ctx context.Context, id string) (*Application, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		UPDATE applications a
		SET released_status = a.status,
		    released_travel_status = ` + releasableTravelStatusSQL + `,
		    released_travel_amount_cents = ` + releasableTravelAmountSQL + `,
		    decision_release_id = NULL,
		    decision_released_at = NOW(),
		    decision_email_sent_at = CASE WHEN a.released_status IS DISTINCT FROM a.status
		        THEN NULL ELSE a.decision_email_sent_at END,
		    announcement_email_sent_at = CASE WHEN a.released_status IS DISTINCT FROM a.status
		        THEN NULL ELSE a.announcement_email_sent_at END,
		    updated_at = NOW()
		WHERE a.id = $1 AND a.hackathon_id = $2 AND a.status IN ('accepted', 'waitlisted', 'rejected')
		RETURNING ` + applicationSelectCols

	hid, err := hackathonID(ctx, s.db)
	if err != nil {
		return nil, err
	}

	var app Application
	err = scanApplication(s.db.QueryRowContext(ctx, query, id, hid), &app)
	if errors.Is(err, sql.ErrNoRows) {
		var exists bool
		if err := s.db.QueryRowContext(ctx,
			`SELECT EXISTS (SELECT 1 FROM applications WHERE id = $1 AND hackathon_id = $2)`, id, hid).Scan(&exists); err != nil {
			return nil, err
		}
		if !exists {
			return nil, ErrNotFound
		}
		return nil, ErrConflict
	}
	if err != nil {
		return nil, err
	}
	return &app, nil
}

// SetTravelStatus sets the travel reimbursement decision on an application.
// The WHERE clause enforces the state machine in SQL:
//   - the applicant must have requested travel (travel_status != 'not_requested')
//   - the application must be in a status that can carry a decision; a draft has
//     not asked for anything yet and a rejected applicant has nothing to reimburse
//   - a submitted travel RSVP pins the travel status, since revoking approval
//     would strand the details and receipts the hacker already sent. Re-setting
//     the status to its current value stays allowed so the call is idempotent.
//
// Refusals come back as one of the ErrTravel* conflicts (all of which wrap
// ErrConflict), or ErrNotFound when no such application exists.
func (s *ApplicationsStore) SetTravelStatus(ctx context.Context, id string, status TravelStatus, approvedAmountCents *int64) (*Application, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		UPDATE applications
		SET travel_status = $2::travel_status,
		    travel_approved_amount_cents = CASE
		        WHEN $2::travel_status = 'approved'::travel_status THEN $3::bigint
		        ELSE NULL::bigint
		    END,
		    updated_at = NOW()
		WHERE id = $1 AND hackathon_id = $4
		  AND travel_status != 'not_requested'
		  AND status IN ('submitted', 'accepted', 'waitlisted')
		  AND (travel_rsvp_status = 'pending' OR travel_status = $2::travel_status)
		RETURNING ` + applicationSelectCols

	hid, err := hackathonID(ctx, s.db)
	if err != nil {
		return nil, err
	}

	var app Application
	err = scanApplication(s.db.QueryRowContext(ctx, query, id, status, approvedAmountCents, hid), &app)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, s.travelStatusConflict(ctx, id, hid)
		}
		return nil, err
	}

	return &app, nil
}

// travelStatusConflict inspects the row a SetTravelStatus update did not match
// so the caller can report which guard rejected the decision.
func (s *ApplicationsStore) travelStatusConflict(ctx context.Context, id, hid string) error {
	var (
		appStatus        ApplicationStatus
		travelStatus     TravelStatus
		travelRSVPStatus RSVPStatus
	)

	err := s.db.QueryRowContext(ctx,
		`SELECT status, travel_status, travel_rsvp_status FROM applications WHERE id = $1 AND hackathon_id = $2`, id, hid,
	).Scan(&appStatus, &travelStatus, &travelRSVPStatus)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		}
		return err
	}

	switch {
	case travelStatus == TravelNotRequested:
		return ErrTravelNotRequested
	case appStatus != StatusSubmitted && appStatus != StatusAccepted && appStatus != StatusWaitlisted:
		return ErrTravelStatusNotDecidable
	case travelRSVPStatus != RSVPPending:
		return ErrTravelRSVPSubmitted
	default:
		// The row satisfies every guard, so a concurrent write moved it between
		// the update and this read.
		return ErrConflict
	}
}

// ResetRSVP clears a submitted RSVP so the hacker can claim or decline their
// spot again. The travel RSVP is cleared along with it: it is only reachable
// through a confirmed RSVP, so leaving it behind would strand travel details
// under a spot that is no longer claimed. Returns the detached receipt paths so
// the caller can remove the objects from storage.
func (s *ApplicationsStore) ResetRSVP(ctx context.Context, id string) (*Application, []string, error) {
	query := `
		UPDATE applications
		SET rsvp_status = 'pending',
		    rsvp_responses = '{}'::jsonb,
		    rsvp_submitted_at = NULL,
		    travel_rsvp_status = 'pending',
		    travel_rsvp_responses = '{}'::jsonb,
		    travel_rsvp_submitted_at = NULL,
		    travel_receipt_paths = '{}',
		    updated_at = NOW()
		WHERE id = $1 AND hackathon_id = $2
		RETURNING ` + applicationSelectCols

	return s.resetRSVPState(ctx, id, query)
}

// ResetTravelRSVP clears a submitted travel RSVP so the hacker can fill the
// travel form again, and returns the detached receipt paths so the caller can
// remove the objects from storage. The event RSVP is left untouched.
func (s *ApplicationsStore) ResetTravelRSVP(ctx context.Context, id string) (*Application, []string, error) {
	query := `
		UPDATE applications
		SET travel_rsvp_status = 'pending',
		    travel_rsvp_responses = '{}'::jsonb,
		    travel_rsvp_submitted_at = NULL,
		    travel_receipt_paths = '{}',
		    updated_at = NOW()
		WHERE id = $1 AND hackathon_id = $2
		RETURNING ` + applicationSelectCols

	return s.resetRSVPState(ctx, id, query)
}

// resetRSVPState runs an RSVP reset (query takes the id and the hackathon),
// reading the receipt paths inside the same transaction so the caller never
// deletes objects for an update that rolled back.
func (s *ApplicationsStore) resetRSVPState(ctx context.Context, id string, query string) (*Application, []string, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	hid, err := hackathonID(ctx, s.db)
	if err != nil {
		return nil, nil, err
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, nil, err
	}
	defer tx.Rollback()

	var receiptPaths StringArray
	err = tx.QueryRowContext(ctx,
		`SELECT travel_receipt_paths FROM applications WHERE id = $1 AND hackathon_id = $2 FOR UPDATE`, id, hid,
	).Scan(&receiptPaths)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil, ErrNotFound
		}
		return nil, nil, err
	}

	var app Application
	if err := scanApplication(tx.QueryRowContext(ctx, query, id, hid), &app); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil, ErrNotFound
		}
		return nil, nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, nil, err
	}

	return &app, receiptPaths, nil
}

// GetStats returns aggregated application statistics
func (s *ApplicationsStore) GetStats(ctx context.Context) (*ApplicationStats, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		SELECT
			COUNT(*) AS total,
			COUNT(*) FILTER (WHERE status = 'submitted') AS submitted,
			COUNT(*) FILTER (WHERE status = 'accepted') AS accepted,
			COUNT(*) FILTER (WHERE status = 'rejected') AS rejected,
			COUNT(*) FILTER (WHERE status = 'waitlisted') AS waitlisted,
			COUNT(*) FILTER (WHERE status = 'draft') AS draft,
			COUNT(*) FILTER (WHERE status = 'accepted' AND rsvp_status = 'pending') AS rsvp_pending,
			COUNT(*) FILTER (WHERE status = 'accepted' AND rsvp_status = 'confirmed') AS rsvp_confirmed,
			COUNT(*) FILTER (WHERE status = 'accepted' AND rsvp_status = 'declined') AS rsvp_declined,
			COUNT(*) FILTER (WHERE status = 'accepted' AND rsvp_status = 'forfeited') AS rsvp_forfeited,
			COUNT(*) FILTER (WHERE status = 'accepted' AND rsvp_status = 'withdrawn') AS rsvp_withdrawn,
			COUNT(c.user_id) AS checked_in,
			COUNT(*) FILTER (WHERE status = 'accepted' AND rsvp_status = 'confirmed' AND c.user_id IS NULL) AS no_shows
		FROM applications a
		LEFT JOIN (
			SELECT DISTINCT user_id FROM scans
			WHERE hackathon_id = @hackathon_id AND scan_type IN (` + checkInScanTypesSQL + `)
		) c ON c.user_id = a.user_id
		WHERE a.hackathon_id = @hackathon_id
	`
	query, args, err := bindHackathon(ctx, s.db, query)
	if err != nil {
		return nil, err
	}

	var stats ApplicationStats
	err = s.db.QueryRowContext(ctx, query, args...).Scan(
		&stats.TotalApplications,
		&stats.Submitted,
		&stats.Accepted,
		&stats.Rejected,
		&stats.Waitlisted,
		&stats.Draft,
		&stats.RSVPPending,
		&stats.RSVPConfirmed,
		&stats.RSVPDeclined,
		&stats.RSVPForfeited,
		&stats.RSVPWithdrawn,
		&stats.CheckedIn,
		&stats.NoShows,
	)
	if err != nil {
		return nil, err
	}

	// Calculate acceptance rate: accepted / (submitted + accepted + rejected + waitlisted)
	reviewed := stats.Submitted + stats.Accepted + stats.Rejected + stats.Waitlisted
	if reviewed > 0 {
		stats.AcceptanceRate = float64(stats.Accepted) / float64(reviewed) * 100
	}

	return &stats, nil
}

// GetTimeline returns per-day started and submitted counts, bucketed by
// calendar day in tz. Days with no activity are omitted; the client fills
// gaps. Each branch reads only an indexed timestamp column, so the planner
// can answer it from idx_applications_created_at_id and
// idx_applications_submitted_at without touching the wide responses JSONB.
func (s *ApplicationsStore) GetTimeline(ctx context.Context, tz string) ([]ApplicationTimelinePoint, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		SELECT to_char(day, 'YYYY-MM-DD'), SUM(started), SUM(submitted)
		FROM (
			SELECT (created_at AT TIME ZONE $1)::date AS day, 1 AS started, 0 AS submitted
			FROM applications
			WHERE hackathon_id = @hackathon_id
			UNION ALL
			SELECT (submitted_at AT TIME ZONE $1)::date, 0, 1
			FROM applications
			WHERE hackathon_id = @hackathon_id AND submitted_at IS NOT NULL
		) events
		GROUP BY day
		ORDER BY day
	`
	query, args, err := bindHackathon(ctx, s.db, query, tz)
	if err != nil {
		return nil, err
	}

	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, timezoneError(err)
	}
	defer rows.Close()

	points := []ApplicationTimelinePoint{}
	for rows.Next() {
		var p ApplicationTimelinePoint
		if err := rows.Scan(&p.Date, &p.Started, &p.Submitted); err != nil {
			return nil, err
		}
		points = append(points, p)
	}
	if err := rows.Err(); err != nil {
		return nil, timezoneError(err)
	}
	return points, nil
}

// GetEventTimeline returns per-hour check-in and other scan counts, bucketed
// by clock hour in tz. Hours with no scans are omitted; the client fills gaps.
func (s *ApplicationsStore) GetEventTimeline(ctx context.Context, tz string) ([]EventTimelinePoint, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		SELECT to_char(hour, 'YYYY-MM-DD"T"HH24'),
			COUNT(*) FILTER (WHERE check_in),
			COUNT(*) FILTER (WHERE NOT check_in)
		FROM (
			SELECT date_trunc('hour', scanned_at AT TIME ZONE $1) AS hour,
				scan_type IN (` + checkInScanTypesSQL + `) AS check_in
			FROM scans
			WHERE hackathon_id = @hackathon_id
		) events
		GROUP BY hour
		ORDER BY hour
	`

	rows, err := scoped(s.db).QueryContext(ctx, query, tz)
	if err != nil {
		return nil, timezoneError(err)
	}
	defer rows.Close()

	points := []EventTimelinePoint{}
	for rows.Next() {
		var p EventTimelinePoint
		if err := rows.Scan(&p.Hour, &p.CheckIns, &p.OtherScans); err != nil {
			return nil, err
		}
		points = append(points, p)
	}
	if err := rows.Err(); err != nil {
		return nil, timezoneError(err)
	}
	return points, nil
}

// timezoneError maps Postgres's invalid_parameter_value (raised for an
// unknown AT TIME ZONE name) to ErrInvalidTimezone. The driver may surface it
// from the query call or from the row iterator, so both paths go through here.
func timezoneError(err error) error {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "22023" {
		return ErrInvalidTimezone
	}
	return err
}

// GetFormOperationsStats returns the cross-form funnel and travel financial
// totals used by the super-admin Forms & Responses workspace. Currency is
// returned as integer cents so dashboard totals do not accumulate float error.
func (s *ApplicationsStore) GetFormOperationsStats(ctx context.Context) (*FormOperationsStats, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		SELECT
			COUNT(*),
			COUNT(*) FILTER (WHERE status = 'draft'),
			COUNT(*) FILTER (WHERE status != 'draft'),
			COUNT(*) FILTER (WHERE status = 'submitted'),
			COUNT(*) FILTER (WHERE status = 'accepted'),
			COUNT(*) FILTER (WHERE status = 'rejected'),
			COUNT(*) FILTER (WHERE status = 'waitlisted'),
			MAX(submitted_at),

			COUNT(*) FILTER (WHERE status = 'accepted'),
			COUNT(*) FILTER (WHERE status = 'accepted' AND rsvp_status = 'pending'),
			COUNT(*) FILTER (WHERE status = 'accepted' AND rsvp_status = 'confirmed'),
			COUNT(*) FILTER (WHERE status = 'accepted' AND rsvp_status = 'declined'),
			MAX(rsvp_submitted_at),

			COUNT(*) FILTER (WHERE travel_status != 'not_requested'),
			COUNT(*) FILTER (WHERE travel_status = 'pending'),
			COUNT(*) FILTER (WHERE travel_status = 'approved'),
			COUNT(*) FILTER (WHERE travel_status = 'rejected'),
			COUNT(*) FILTER (WHERE status = 'accepted' AND rsvp_status = 'confirmed' AND travel_status = 'approved'),
			COUNT(*) FILTER (WHERE status = 'accepted' AND rsvp_status = 'confirmed' AND travel_status = 'approved' AND travel_rsvp_status = 'pending'),
			COUNT(*) FILTER (WHERE travel_rsvp_status = 'confirmed'),
			COUNT(*) FILTER (WHERE travel_rsvp_status = 'declined'),
			COUNT(*) FILTER (WHERE CARDINALITY(travel_receipt_paths) > 0),
			COALESCE(SUM(CARDINALITY(travel_receipt_paths)), 0),
			COALESCE(SUM(travel_estimated_cost_cents) FILTER (WHERE travel_status != 'not_requested'), 0),
			COALESCE(SUM(travel_approved_amount_cents) FILTER (WHERE travel_status = 'approved'), 0),
			MAX(travel_rsvp_submitted_at),

			COUNT(c.user_id),
			COUNT(c.user_id) FILTER (WHERE status = 'accepted' AND rsvp_status = 'confirmed'),
			COUNT(c.user_id) FILTER (WHERE rsvp_status != 'confirmed'),
			COUNT(*) FILTER (WHERE status = 'accepted' AND rsvp_status = 'confirmed' AND c.user_id IS NULL),
			MAX(c.checked_in_at)
		FROM applications a
		LEFT JOIN (
			SELECT user_id, MIN(scanned_at) AS checked_in_at FROM scans
			WHERE hackathon_id = @hackathon_id AND scan_type IN (` + checkInScanTypesSQL + `)
			GROUP BY user_id
		) c ON c.user_id = a.user_id
		WHERE a.hackathon_id = @hackathon_id`
	query, args, err := bindHackathon(ctx, s.db, query)
	if err != nil {
		return nil, err
	}

	var stats FormOperationsStats
	err = s.db.QueryRowContext(ctx, query, args...).Scan(
		&stats.Applications.Started,
		&stats.Applications.Drafts,
		&stats.Applications.Submitted,
		&stats.Applications.AwaitingDecision,
		&stats.Applications.Accepted,
		&stats.Applications.Rejected,
		&stats.Applications.Waitlisted,
		&stats.Applications.LatestSubmission,
		&stats.RSVP.Eligible,
		&stats.RSVP.Pending,
		&stats.RSVP.Confirmed,
		&stats.RSVP.Declined,
		&stats.RSVP.LatestResponse,
		&stats.Travel.Requested,
		&stats.Travel.DecisionPending,
		&stats.Travel.Approved,
		&stats.Travel.Rejected,
		&stats.Travel.FormEligible,
		&stats.Travel.FormPending,
		&stats.Travel.FormSubmitted,
		&stats.Travel.FormDeclined,
		&stats.Travel.PeopleWithReceipts,
		&stats.Travel.ReceiptFiles,
		&stats.Travel.RequestedEstimateCents,
		&stats.Travel.ApprovedAmountCents,
		&stats.Travel.LatestTravelFormSubmission,
		&stats.Attendance.CheckedIn,
		&stats.Attendance.CheckedInConfirmed,
		&stats.Attendance.CheckedInWithoutRSVP,
		&stats.Attendance.NoShows,
		&stats.Attendance.LatestCheckIn,
	)
	if err != nil {
		return nil, err
	}

	if stats.Applications.Started > 0 {
		stats.Applications.CompletionRate = float64(stats.Applications.Submitted) / float64(stats.Applications.Started) * 100
	}
	if stats.RSVP.Eligible > 0 {
		stats.RSVP.ResponseRate = float64(stats.RSVP.Confirmed+stats.RSVP.Declined) / float64(stats.RSVP.Eligible) * 100
	}
	if stats.RSVP.Confirmed > 0 {
		stats.Attendance.ShowRate = float64(stats.Attendance.CheckedInConfirmed) / float64(stats.RSVP.Confirmed) * 100
	}

	return &stats, nil
}

// CheckInEligibility is everything the scanner needs to decide whether a hacker
// may be checked in, read in one round trip.
type CheckInEligibility struct {
	Status     ApplicationStatus
	RSVPStatus RSVPStatus
	// PromotedWalkIn reports whether the hacker was let in through the walk-in
	// queue. Promotion never touches rsvp_status — the hacker is standing at the
	// door, and consuming their one-shot RSVP would close the form before they
	// can give us an emergency contact — so a promoted row is a door credential
	// in its own right.
	PromotedWalkIn bool
}

func (s *ApplicationsStore) GetCheckInEligibility(ctx context.Context, userID string) (*CheckInEligibility, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		SELECT a.status, a.rsvp_status,
		       EXISTS (SELECT 1 FROM walk_ins w
		               WHERE w.user_id = a.user_id AND w.hackathon_id = a.hackathon_id
		                 AND w.promoted_at IS NOT NULL)
		FROM applications a
		WHERE a.user_id = $1 AND a.hackathon_id = @hackathon_id
	`
	query, args, err := bindHackathon(ctx, s.db, query, userID)
	if err != nil {
		return nil, err
	}

	var eligibility CheckInEligibility
	err = s.db.QueryRowContext(ctx, query, args...).Scan(
		&eligibility.Status, &eligibility.RSVPStatus, &eligibility.PromotedWalkIn,
	)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	return &eligibility, nil
}

// SetMealGroup assigns a meal group to an application only if one is not already set
func (s *ApplicationsStore) SetMealGroup(ctx context.Context, id string, mealGroup string) (*string, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		UPDATE applications
		SET meal_group = COALESCE(meal_group, $2),
		    updated_at = CASE WHEN meal_group IS NULL THEN NOW() ELSE updated_at END
		WHERE id = $1 AND hackathon_id = @hackathon_id
		RETURNING meal_group
	`
	query, args, err := bindHackathon(ctx, s.db, query, id, mealGroup)
	if err != nil {
		return nil, err
	}

	var assigned *string
	err = s.db.QueryRowContext(ctx, query, args...).Scan(&assigned)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}

	return assigned, nil
}

// GetMealGroupByUserID returns the assigned meal group for a user
func (s *ApplicationsStore) GetMealGroupByUserID(ctx context.Context, userID string) (*string, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query, args, err := bindHackathon(ctx, s.db,
		`SELECT meal_group FROM applications WHERE user_id = $1 AND hackathon_id = @hackathon_id`, userID)
	if err != nil {
		return nil, err
	}

	var mealGroup *string
	err = s.db.QueryRowContext(ctx, query, args...).Scan(&mealGroup)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return mealGroup, err
}

// DecisionEmailKind identifies which outbound email blast a send belongs to.
// Each kind is tracked in its own column so an announcement never suppresses
// the per-decision email, or vice versa.
type DecisionEmailKind string

const (
	// DecisionEmailKindDecision is the per-status email that tells an applicant
	// whether they were accepted, waitlisted, or rejected.
	DecisionEmailKindDecision DecisionEmailKind = "decision"
	// DecisionEmailKindAnnouncement is the neutral "decisions are out" blast that
	// deliberately does not reveal the outcome.
	DecisionEmailKindAnnouncement DecisionEmailKind = "announcement"
)

// DecisionEmailStatuses are the only statuses a decision email may be sent to.
// Draft and submitted applicants have no decision to communicate.
var DecisionEmailStatuses = []ApplicationStatus{StatusAccepted, StatusWaitlisted, StatusRejected}

// decisionEmailColumn maps a kind to its tracking column. The value is
// interpolated into SQL, so only whitelisted kinds are accepted to prevent
// SQL injection.
func decisionEmailColumn(kind DecisionEmailKind) (string, error) {
	switch kind {
	case DecisionEmailKindDecision:
		return "decision_email_sent_at", nil
	case DecisionEmailKindAnnouncement:
		return "announcement_email_sent_at", nil
	}
	return "", fmt.Errorf("unknown decision email kind: %q", kind)
}

type DecisionEmailRecipient struct {
	ApplicationID string            `json:"application_id"`
	UserID        string            `json:"user_id"`
	Email         string            `json:"email"`
	FirstName     *string           `json:"first_name"`
	LastName      *string           `json:"last_name"`
	Status        ApplicationStatus `json:"status"`
}

type EmailSendCounts struct {
	Total   int64 `json:"total"`
	Sent    int64 `json:"sent"`
	Pending int64 `json:"pending"`
}

type DecisionEmailStats struct {
	Accepted     EmailSendCounts `json:"accepted"`
	Waitlisted   EmailSendCounts `json:"waitlisted"`
	Rejected     EmailSendCounts `json:"rejected"`
	Announcement EmailSendCounts `json:"announcement"`
}

// GetDecisionEmailRecipients returns applicants whose released decision is one
// of the given statuses: an email describes what the hacker can see in the
// portal, never a decision set since. A non-empty releaseID narrows it to the
// applicants that release published. When onlyUnsent is true, anyone already
// emailed for this kind is excluded.
func (s *ApplicationsStore) GetDecisionEmailRecipients(ctx context.Context, statuses []ApplicationStatus, kind DecisionEmailKind, onlyUnsent bool, releaseID string) ([]DecisionEmailRecipient, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration*2)
	defer cancel()

	if len(statuses) == 0 {
		return nil, nil
	}

	column, err := decisionEmailColumn(kind)
	if err != nil {
		return nil, err
	}

	statusValues := make([]string, len(statuses))
	for i, status := range statuses {
		statusValues[i] = string(status)
	}

	query := `
		SELECT a.id, a.user_id, u.email,
		       a.responses->>'first_name' AS first_name,
		       a.responses->>'last_name' AS last_name,
		       a.released_status
		FROM applications a
		INNER JOIN users u ON a.user_id = u.id
		WHERE a.hackathon_id = $1 AND a.released_status = ANY($2::application_status[])`
	hid, err := hackathonID(ctx, s.db)
	if err != nil {
		return nil, err
	}
	args := []any{hid, statusValues}

	if releaseID != "" {
		args = append(args, releaseID)
		query += "\n\t\t  AND a.decision_release_id = $3"
	}

	if onlyUnsent {
		query += "\n\t\t  AND a." + column + " IS NULL"
	}

	query += "\n\t\tORDER BY u.email"

	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var recipients []DecisionEmailRecipient
	for rows.Next() {
		var recipient DecisionEmailRecipient
		if err := rows.Scan(
			&recipient.ApplicationID,
			&recipient.UserID,
			&recipient.Email,
			&recipient.FirstName,
			&recipient.LastName,
			&recipient.Status,
		); err != nil {
			return nil, err
		}
		recipients = append(recipients, recipient)
	}

	return recipients, rows.Err()
}

// SetDecisionEmailSent stamps (sent=true) or clears (sent=false) the tracking
// column for the given applications. Clearing is how failed sends are handed
// back so a later run retries only them.
func (s *ApplicationsStore) SetDecisionEmailSent(ctx context.Context, applicationIDs []string, kind DecisionEmailKind, sent bool) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration*2)
	defer cancel()

	if len(applicationIDs) == 0 {
		return nil
	}

	column, err := decisionEmailColumn(kind)
	if err != nil {
		return err
	}

	value := "NULL"
	if sent {
		value = "NOW()"
	}

	query := `
		UPDATE applications
		SET ` + column + ` = ` + value + `
		WHERE id = ANY($1::uuid[]) AND hackathon_id = @hackathon_id`
	query, args, err := bindHackathon(ctx, s.db, query, applicationIDs)
	if err != nil {
		return err
	}

	_, err = s.db.ExecContext(ctx, query, args...)
	return err
}

// CountSubmittedByStatus returns how many applications were submitted at or
// before the given instant, keyed by their current status. submitted_at
// survives a reopen and resubmit, so an applicant keeps their original place.
func (s *ApplicationsStore) CountSubmittedByStatus(ctx context.Context, before time.Time) (map[ApplicationStatus]int, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		SELECT status, COUNT(*)
		FROM applications
		WHERE hackathon_id = @hackathon_id AND submitted_at <= $1
		GROUP BY status
	`
	query, args, err := bindHackathon(ctx, s.db, query, before)
	if err != nil {
		return nil, err
	}

	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	counts := make(map[ApplicationStatus]int)
	for rows.Next() {
		var status ApplicationStatus
		var count int
		if err := rows.Scan(&status, &count); err != nil {
			return nil, err
		}
		counts[status] = count
	}

	return counts, rows.Err()
}

// GetDecisionEmailStats returns per-status sent/pending counts for both email
// kinds over released decisions, so the Send Emails dialog can show what a run
// would actually do.
func (s *ApplicationsStore) GetDecisionEmailStats(ctx context.Context) (*DecisionEmailStats, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	query := `
		SELECT
			COUNT(*) FILTER (WHERE released_status = 'accepted') AS accepted_total,
			COUNT(*) FILTER (WHERE released_status = 'accepted' AND decision_email_sent_at IS NOT NULL) AS accepted_sent,
			COUNT(*) FILTER (WHERE released_status = 'waitlisted') AS waitlisted_total,
			COUNT(*) FILTER (WHERE released_status = 'waitlisted' AND decision_email_sent_at IS NOT NULL) AS waitlisted_sent,
			COUNT(*) FILTER (WHERE released_status = 'rejected') AS rejected_total,
			COUNT(*) FILTER (WHERE released_status = 'rejected' AND decision_email_sent_at IS NOT NULL) AS rejected_sent,
			COUNT(*) FILTER (WHERE released_status IN ('accepted', 'waitlisted', 'rejected')) AS announcement_total,
			COUNT(*) FILTER (WHERE released_status IN ('accepted', 'waitlisted', 'rejected') AND announcement_email_sent_at IS NOT NULL) AS announcement_sent
		FROM applications
		WHERE hackathon_id = @hackathon_id
	`
	query, args, err := bindHackathon(ctx, s.db, query)
	if err != nil {
		return nil, err
	}

	var stats DecisionEmailStats
	err = s.db.QueryRowContext(ctx, query, args...).Scan(
		&stats.Accepted.Total, &stats.Accepted.Sent,
		&stats.Waitlisted.Total, &stats.Waitlisted.Sent,
		&stats.Rejected.Total, &stats.Rejected.Sent,
		&stats.Announcement.Total, &stats.Announcement.Sent,
	)
	if err != nil {
		return nil, err
	}

	for _, counts := range []*EmailSendCounts{
		&stats.Accepted, &stats.Waitlisted, &stats.Rejected, &stats.Announcement,
	} {
		counts.Pending = counts.Total - counts.Sent
	}

	return &stats, nil
}
