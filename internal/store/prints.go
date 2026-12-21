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

type PrintJobStatus string

const (
	PrintPending          PrintJobStatus = "pending"
	PrintChangesRequested PrintJobStatus = "changes_requested"
	PrintRejected         PrintJobStatus = "rejected"
	PrintCancelled        PrintJobStatus = "cancelled"
	PrintQueued           PrintJobStatus = "queued"
	PrintPrinting         PrintJobStatus = "printing"
	PrintReady            PrintJobStatus = "ready"
	PrintPickedUp         PrintJobStatus = "picked_up"
)

// printActiveSQL is a job still in motion: anything not picked up, turned
// down or withdrawn. It bounds how many jobs a hacker can be on.
const printActiveSQL = `j.status IN ('pending', 'changes_requested', 'queued', 'printing', 'ready')`

// Print job refusals. ErrPrintJobState is a race (someone else moved the job
// first); the printer ones are about the machine picked to start it on.
var (
	ErrPrintJobState   = errors.New("this print has already moved on; refresh to see where it is")
	ErrPrinterBusy     = fmt.Errorf("%w: that printer is already printing something", ErrConflict)
	ErrPrinterOffline  = fmt.Errorf("%w: that printer is marked offline", ErrConflict)
	ErrPrinterNotFound = errors.New("that printer doesn't exist")
)

// PrintAction is an organizer's move on a job at the print desk.
type PrintAction string

const (
	PrintApprove        PrintAction = "approve"
	PrintRequestChanges PrintAction = "changes"
	PrintReject         PrintAction = "reject"
	PrintStart          PrintAction = "start"
	PrintRetry          PrintAction = "retry"
	PrintDone           PrintAction = "done"
	PrintPickUp         PrintAction = "pickup"
)

// printActionFrom is the statuses each action can move a job out of.
var printActionFrom = map[PrintAction][]PrintJobStatus{
	PrintApprove:        {PrintPending},
	PrintRequestChanges: {PrintPending, PrintQueued, PrintPrinting},
	PrintReject:         {PrintPending, PrintChangesRequested, PrintQueued},
	PrintStart:          {PrintQueued},
	PrintRetry:          {PrintPrinting},
	PrintDone:           {PrintPrinting},
	PrintPickUp:         {PrintReady},
}

// ValidPrintAction reports whether action is one Act understands.
func ValidPrintAction(action PrintAction) bool {
	_, ok := printActionFrom[action]
	return ok
}

// PrintActionInput carries what an action needs: Message for changes, reject
// and retry; PrinterID and EstMinutes for start.
type PrintActionInput struct {
	Message    string
	PrinterID  string
	EstMinutes int
}

// PrintJobMember is a teammate on a print job, shaped like a hardware one.
type PrintJobMember = HardwareRequestMember

// PrintFile is an uploaded STL and what was read from it.
type PrintFile struct {
	Path      string
	Name      string
	Triangles int
	// SizeMM is the model's bounding box, taken to be millimetres.
	SizeMM [3]float64
}

type PrintJob struct {
	ID          string          `json:"id"`
	RequesterID *string         `json:"requester_id"`
	TeamID      *string         `json:"team_id"`
	TeamName    *string         `json:"team_name"`
	Status      PrintJobStatus  `json:"status"`
	FilePath    string          `json:"-"`
	FileName    string          `json:"file_name"`
	Triangles   int             `json:"triangles"`
	SizeMM      [3]float64      `json:"size_mm"`
	Copies      int             `json:"copies"`
	Responses   json.RawMessage `json:"responses" swaggertype:"object"`
	// StaffMessage is the desk's last word to the team: what to fix, why it
	// was turned down, or why a print is being retried.
	StaffMessage string `json:"staff_message"`
	// TeamMessage is the team's typed answer to a request for changes, sent
	// instead of a new file. A re-upload clears it.
	TeamMessage    string     `json:"team_message"`
	DecidedByEmail *string    `json:"decided_by_email,omitempty"`
	DecidedAt      *time.Time `json:"decided_at"`
	PrinterID      *string    `json:"printer_id"`
	PrinterName    *string    `json:"printer_name"`
	EstMinutes     *int       `json:"est_minutes"`
	StartedAt      *time.Time `json:"started_at"`
	FinishedAt     *time.Time `json:"finished_at"`
	PickedUpAt     *time.Time `json:"picked_up_at"`
	// QueuePosition is how many queued jobs are ahead of this one; only set
	// while it is queued.
	QueuePosition *int             `json:"queue_position"`
	CreatedAt     time.Time        `json:"created_at"`
	UpdatedAt     time.Time        `json:"updated_at"`
	Members       []PrintJobMember `json:"members"`
}

type Printer struct {
	ID           string    `json:"id"`
	Name         string    `json:"name"`
	Offline      bool      `json:"offline"`
	DisplayOrder int       `json:"display_order"`
	CreatedAt    time.Time `json:"created_at"`
	UpdatedAt    time.Time `json:"updated_at"`
}

// PrinterState is a printer as hackers see it: whether it's printing, free
// or down, never whose print is on it.
type PrinterState struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	// Status is printing, idle or offline. A printer switched offline
	// mid-print still reads as printing until that print comes off.
	Status string `json:"status"`
}

// PrintQueueClock is what the hacker-side wait estimate works from.
type PrintQueueClock struct {
	// Running is each print on a printer that's still in service.
	Running []PrintRun
	// IdlePrinters counts printers in service with nothing on them.
	IdlePrinters int
	// AvgMinutes is the mean of the desk's estimates so far; 0 before any.
	AvgMinutes float64
}

// PrintRun is a print on a printer: when it started and the desk's estimate.
type PrintRun struct {
	StartedAt  time.Time
	EstMinutes *int
}

// Print job list filters, one per tab on the desk's queue.
const (
	PrintFilterAll      = "all"
	PrintFilterReview   = "review"
	PrintFilterChanges  = "changes"
	PrintFilterQueue    = "queue"
	PrintFilterPrinting = "printing"
	PrintFilterReady    = "ready"
	PrintFilterDone     = "done"
)

var printFilterSQL = map[string]string{
	PrintFilterAll:      `TRUE`,
	PrintFilterReview:   `j.status = 'pending'`,
	PrintFilterChanges:  `j.status = 'changes_requested'`,
	PrintFilterQueue:    `j.status = 'queued'`,
	PrintFilterPrinting: `j.status = 'printing'`,
	PrintFilterReady:    `j.status = 'ready'`,
	PrintFilterDone:     `j.status IN ('picked_up', 'rejected', 'cancelled')`,
}

// ValidPrintFilter reports whether filter is one List understands.
func ValidPrintFilter(filter string) bool {
	_, ok := printFilterSQL[filter]
	return ok
}

// PrintJobCounts is how many jobs each filter tab holds.
type PrintJobCounts struct {
	Review   int `json:"review"`
	Changes  int `json:"changes"`
	Queue    int `json:"queue"`
	Printing int `json:"printing"`
	Ready    int `json:"ready"`
	Done     int `json:"done"`
}

type PrintsStore struct {
	db *sql.DB
}

const printJobSelect = `
	SELECT j.id, j.requester_id, j.team_id, t.name, j.status, j.file_path, j.file_name, j.triangles,
	       j.size_x_mm, j.size_y_mm, j.size_z_mm, j.copies, j.responses, j.staff_message,
	       j.team_message, d.email, j.decided_at, j.printer_id, p.name, j.est_minutes,
	       j.started_at, j.finished_at, j.picked_up_at,
	       CASE WHEN j.status = 'queued' THEN (
	           SELECT COUNT(*) FROM print_jobs q
	           WHERE q.hackathon_id = j.hackathon_id AND q.status = 'queued' AND q.created_at < j.created_at
	       ) END,
	       j.created_at, j.updated_at
	FROM print_jobs j
	LEFT JOIN teams t ON t.id = j.team_id
	LEFT JOIN users d ON d.id = j.decided_by
	LEFT JOIN printers p ON p.id = j.printer_id`

func scanPrintJobs(rows *sql.Rows) ([]PrintJob, error) {
	defer rows.Close()
	jobs := []PrintJob{}
	for rows.Next() {
		var j PrintJob
		if err := rows.Scan(&j.ID, &j.RequesterID, &j.TeamID, &j.TeamName, &j.Status, &j.FilePath, &j.FileName, &j.Triangles,
			&j.SizeMM[0], &j.SizeMM[1], &j.SizeMM[2], &j.Copies, &j.Responses, &j.StaffMessage,
			&j.TeamMessage, &j.DecidedByEmail, &j.DecidedAt, &j.PrinterID, &j.PrinterName, &j.EstMinutes,
			&j.StartedAt, &j.FinishedAt, &j.PickedUpAt, &j.QueuePosition,
			&j.CreatedAt, &j.UpdatedAt); err != nil {
			return nil, err
		}
		jobs = append(jobs, j)
	}
	return jobs, rows.Err()
}

// attachTeams fills in each job's members, one query for the whole page.
func (s *PrintsStore) attachTeams(ctx context.Context, jobs []PrintJob) error {
	if len(jobs) == 0 {
		return nil
	}
	ids := make([]string, len(jobs))
	byID := make(map[string]*PrintJob, len(jobs))
	for i := range jobs {
		ids[i] = jobs[i].ID
		jobs[i].Members = []PrintJobMember{}
		byID[jobs[i].ID] = &jobs[i]
	}

	query, args, err := bindHackathon(ctx, s.db, `
		SELECT m.job_id, u.id, u.email, a.responses->>'first_name', a.responses->>'last_name',
		       EXISTS (SELECT 1 FROM scans s WHERE s.user_id = u.id AND s.hackathon_id = @hackathon_id AND s.scan_type IN (`+checkInScanTypesSQL+`)),
		       u.photo_path, u.profile_picture_url
		FROM print_job_members m
		JOIN print_jobs j ON j.id = m.job_id
		JOIN users u ON u.id = m.user_id
		LEFT JOIN applications a ON a.user_id = u.id AND a.hackathon_id = @hackathon_id
		WHERE m.job_id = ANY($1::uuid[])
		ORDER BY u.id = j.requester_id DESC, u.email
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
		var jobID string
		var m PrintJobMember
		if err := rows.Scan(&jobID, &m.UserID, &m.Email, &m.FirstName, &m.LastName, &m.CheckedIn,
			&m.PhotoPath, &m.ProfilePictureURL); err != nil {
			return err
		}
		byID[jobID].Members = append(byID[jobID].Members, m)
	}
	return rows.Err()
}

// listJobs runs printJobSelect with a WHERE/ORDER tail and attaches teams.
func (s *PrintsStore) listJobs(ctx context.Context, tail string, args ...any) ([]PrintJob, error) {
	query, args, err := bindHackathon(ctx, s.db, printJobSelect+tail, args...)
	if err != nil {
		return nil, err
	}
	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	jobs, err := scanPrintJobs(rows)
	if err != nil {
		return nil, err
	}
	return jobs, s.attachTeams(ctx, jobs)
}

func (s *PrintsStore) GetJob(ctx context.Context, id string) (*PrintJob, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	jobs, err := s.listJobs(ctx, ` WHERE j.id = $1 AND j.hackathon_id = @hackathon_id`, id)
	if err != nil {
		return nil, err
	}
	if len(jobs) == 0 {
		return nil, ErrNotFound
	}
	return &jobs[0], nil
}

// CreateJob files a pending print for a team; memberIDs is who is on it now.
func (s *PrintsStore) CreateJob(ctx context.Context, requesterID, teamID string, memberIDs []string, file PrintFile, copies int, responses json.RawMessage) (*PrintJob, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var id string
	if err := scoped(tx).QueryRowContext(ctx, `
		INSERT INTO print_jobs (hackathon_id, requester_id, team_id, file_path, file_name, triangles, size_x_mm, size_y_mm, size_z_mm, copies, responses)
		VALUES (@hackathon_id, $1, $10, $2, $3, $4, $5, $6, $7, $8, $9)
		RETURNING id
	`, requesterID, file.Path, file.Name, file.Triangles, file.SizeMM[0], file.SizeMM[1], file.SizeMM[2],
		copies, responses, teamID).Scan(&id); err != nil {
		return nil, err
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO print_job_members (job_id, user_id)
		SELECT $1::uuid, unnest($2::uuid[])
	`, id, memberIDs); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetJob(ctx, id)
}

// ListForUser returns the jobs userID is on, or that their team sent before
// they joined (those count toward their cap), newest first.
func (s *PrintsStore) ListForUser(ctx context.Context, userID string) ([]PrintJob, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	return s.listJobs(ctx, `
		WHERE j.hackathon_id = @hackathon_id
		  AND (j.id IN (SELECT job_id FROM print_job_members WHERE user_id = $1)
		       OR j.team_id = (SELECT team_id FROM team_members WHERE user_id = $1 AND hackathon_id = @hackathon_id))
		ORDER BY j.created_at DESC`, userID)
}

// CountActiveForTeam is how many of teamID's prints are still in motion. It
// bounds how many a team can send.
func (s *PrintsStore) CountActiveForTeam(ctx context.Context, teamID string) (int, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	var n int
	err := s.db.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM print_jobs j WHERE j.team_id = $1 AND `+printActiveSQL, teamID).Scan(&n)
	return n, err
}

// teamTransition moves a job on behalf of a team member: 404 unless userID is
// on the job or on its team now, ErrPrintJobState unless the job is in one of
// from.
func (s *PrintsStore) teamTransition(ctx context.Context, id, userID, set string, from []PrintJobStatus, args ...any) (*PrintJob, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	var member bool
	if err := s.db.QueryRowContext(ctx, `
		SELECT EXISTS (SELECT 1 FROM print_job_members WHERE job_id = $1 AND user_id = $2)
		    OR EXISTS (SELECT 1 FROM print_jobs j JOIN team_members m ON m.team_id = j.team_id
		               WHERE j.id = $1 AND m.user_id = $2)`,
		id, userID).Scan(&member); err != nil {
		return nil, err
	}
	if !member {
		return nil, ErrNotFound
	}
	if err := s.transition(ctx, id, set, from, args...); err != nil {
		return nil, err
	}
	return s.GetJob(ctx, id)
}

// transition runs one guarded UPDATE: SET set WHERE the job is in one of from.
// $1 is the job id and $2 the allowed statuses; set's own arguments start at $3.
func (s *PrintsStore) transition(ctx context.Context, id, set string, from []PrintJobStatus, args ...any) error {
	allowed := make([]string, len(from))
	for i, f := range from {
		allowed[i] = string(f)
	}
	result, err := scoped(s.db).ExecContext(ctx,
		`UPDATE print_jobs SET `+set+` WHERE id = $1 AND hackathon_id = @hackathon_id AND status::text = ANY($2::text[])`,
		append([]any{id, allowed}, args...)...)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return ErrPrinterBusy
		}
		return err
	}
	if n, err := result.RowsAffected(); err != nil {
		return err
	} else if n > 0 {
		return nil
	}
	var exists bool
	if err := scoped(s.db).QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM print_jobs WHERE id = $1 AND hackathon_id = @hackathon_id)`, id).Scan(&exists); err != nil {
		return err
	}
	if !exists {
		return ErrNotFound
	}
	return ErrPrintJobState
}

// ReplaceFile swaps in a fixed STL for a job the desk sent back, and puts it
// back up for review. It keeps created_at, so the job keeps its place. message
// is the team's note with it; an empty one clears an earlier reply, which was
// about the old file.
func (s *PrintsStore) ReplaceFile(ctx context.Context, id, userID string, file PrintFile, message string) (*PrintJob, error) {
	return s.teamTransition(ctx, id, userID, `
		status = 'pending', file_path = $3, file_name = $4, triangles = $5,
		size_x_mm = $6, size_y_mm = $7, size_z_mm = $8, team_message = $9`,
		[]PrintJobStatus{PrintChangesRequested},
		file.Path, file.Name, file.Triangles, file.SizeMM[0], file.SizeMM[1], file.SizeMM[2], message)
}

// Reply answers the desk's request for changes in words, keeping the file, and
// puts the job back up for review in its place.
func (s *PrintsStore) Reply(ctx context.Context, id, userID, message string) (*PrintJob, error) {
	return s.teamTransition(ctx, id, userID, `status = 'pending', team_message = $3`,
		[]PrintJobStatus{PrintChangesRequested}, message)
}

// Cancel withdraws a job for a team member, before it starts printing.
func (s *PrintsStore) Cancel(ctx context.Context, id, userID string) (*PrintJob, error) {
	return s.teamTransition(ctx, id, userID, `status = 'cancelled'`,
		[]PrintJobStatus{PrintPending, PrintChangesRequested, PrintQueued})
}

// Act applies an organizer's action to a job. Starting needs a printer that
// is up and idle: ErrPrinterOffline or ErrPrinterBusy otherwise.
func (s *PrintsStore) Act(ctx context.Context, id, adminID string, action PrintAction, in PrintActionInput) (*PrintJob, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	from, ok := printActionFrom[action]
	if !ok {
		return nil, fmt.Errorf("unknown print action %q", action)
	}
	// Leaving the printer clears the run, so the job reads as waiting again.
	const offPrinter = `printer_id = NULL, est_minutes = NULL, started_at = NULL`
	var set string
	var args []any
	switch action {
	case PrintApprove:
		set, args = `status = 'queued', decided_by = $3, decided_at = now(), staff_message = ''`, []any{adminID}
	case PrintRequestChanges:
		set, args = `status = 'changes_requested', decided_by = $3, decided_at = now(), staff_message = $4, `+offPrinter,
			[]any{adminID, in.Message}
	case PrintReject:
		set, args = `status = 'rejected', decided_by = $3, decided_at = now(), staff_message = $4`, []any{adminID, in.Message}
	case PrintStart:
		var offline bool
		err := scoped(s.db).QueryRowContext(ctx, `SELECT offline FROM printers WHERE id = $1 AND hackathon_id = @hackathon_id`, in.PrinterID).Scan(&offline)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrPrinterNotFound
		}
		if err != nil {
			return nil, err
		}
		if offline {
			return nil, ErrPrinterOffline
		}
		set, args = `status = 'printing', printer_id = $3, est_minutes = $4, started_at = now(), staff_message = ''`,
			[]any{in.PrinterID, in.EstMinutes}
	case PrintRetry:
		set, args = `status = 'queued', staff_message = $3, `+offPrinter, []any{in.Message}
	case PrintDone:
		set = `status = 'ready', finished_at = now()`
	case PrintPickUp:
		set = `status = 'picked_up', picked_up_at = now()`
	}
	if err := s.transition(ctx, id, set, from, args...); err != nil {
		return nil, err
	}
	return s.GetJob(ctx, id)
}

// printListLimit bounds the organizer queue.
// shortcut: no pagination, six printers get through a few hundred jobs at most; page it if a tab ever nears this.
const printListLimit = 500

// List returns the jobs in one filter tab, optionally searched by file name or
// a team member's name or email. Open tabs read oldest first, as a queue; done
// and all read newest first.
func (s *PrintsStore) List(ctx context.Context, filter, q string) ([]PrintJob, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	where, ok := printFilterSQL[filter]
	if !ok {
		return nil, fmt.Errorf("unknown print filter %q", filter)
	}
	order := "j.created_at ASC"
	if filter == PrintFilterDone || filter == PrintFilterAll {
		order = "j.updated_at DESC"
	}

	return s.listJobs(ctx, `
		WHERE j.hackathon_id = @hackathon_id AND `+where+`
		  AND ($1 = '' OR j.file_name ILIKE '%' || $1 || '%' OR t.name ILIKE '%' || $1 || '%' OR EXISTS (
		      SELECT 1 FROM print_job_members m
		      JOIN users u ON u.id = m.user_id
		      LEFT JOIN applications a ON a.user_id = m.user_id AND a.hackathon_id = @hackathon_id
		      WHERE m.job_id = j.id
		        AND (u.email ILIKE '%' || $1 || '%'
		             OR concat_ws(' ', a.responses->>'first_name', a.responses->>'last_name') ILIKE '%' || $1 || '%')))
		ORDER BY `+order+`
		LIMIT $2`, strings.TrimSpace(q), printListLimit)
}

func (s *PrintsStore) Counts(ctx context.Context) (PrintJobCounts, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	var c PrintJobCounts
	err := scoped(s.db).QueryRowContext(ctx, `
		SELECT COUNT(*) FILTER (WHERE `+printFilterSQL[PrintFilterReview]+`),
		       COUNT(*) FILTER (WHERE `+printFilterSQL[PrintFilterChanges]+`),
		       COUNT(*) FILTER (WHERE `+printFilterSQL[PrintFilterQueue]+`),
		       COUNT(*) FILTER (WHERE `+printFilterSQL[PrintFilterPrinting]+`),
		       COUNT(*) FILTER (WHERE `+printFilterSQL[PrintFilterReady]+`),
		       COUNT(*) FILTER (WHERE `+printFilterSQL[PrintFilterDone]+`)
		FROM print_jobs j
		WHERE j.hackathon_id = @hackathon_id
	`).Scan(&c.Review, &c.Changes, &c.Queue, &c.Printing, &c.Ready, &c.Done)
	return c, err
}

func (s *PrintsStore) PrinterStates(ctx context.Context) ([]PrinterState, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	rows, err := scoped(s.db).QueryContext(ctx, `
		SELECT p.id, p.name,
		       CASE WHEN EXISTS (SELECT 1 FROM print_jobs j WHERE j.printer_id = p.id AND j.status = 'printing') THEN 'printing'
		            WHEN p.offline THEN 'offline'
		            ELSE 'idle' END
		FROM printers p WHERE p.hackathon_id = @hackathon_id ORDER BY p.display_order, lower(p.name)`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	states := []PrinterState{}
	for rows.Next() {
		var st PrinterState
		if err := rows.Scan(&st.ID, &st.Name, &st.Status); err != nil {
			return nil, err
		}
		states = append(states, st)
	}
	return states, rows.Err()
}

// QueueClock reads what the wait estimate needs. A printer switched offline
// mid-print takes nothing after that print, so it's left out.
func (s *PrintsStore) QueueClock(ctx context.Context) (PrintQueueClock, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	var c PrintQueueClock
	var avg sql.NullFloat64
	if err := scoped(s.db).QueryRowContext(ctx, `
		SELECT
		  (SELECT COUNT(*) FROM printers p WHERE p.hackathon_id = @hackathon_id AND NOT p.offline AND NOT EXISTS (
		      SELECT 1 FROM print_jobs j WHERE j.printer_id = p.id AND j.status = 'printing')),
		  (SELECT AVG(est_minutes)::float8 FROM print_jobs WHERE hackathon_id = @hackathon_id AND est_minutes IS NOT NULL)
	`).Scan(&c.IdlePrinters, &avg); err != nil {
		return c, err
	}
	c.AvgMinutes = avg.Float64

	rows, err := scoped(s.db).QueryContext(ctx, `
		SELECT j.started_at, j.est_minutes FROM print_jobs j
		JOIN printers p ON p.id = j.printer_id
		WHERE p.hackathon_id = @hackathon_id AND j.status = 'printing' AND NOT p.offline AND j.started_at IS NOT NULL`)
	if err != nil {
		return c, err
	}
	defer rows.Close()
	for rows.Next() {
		var run PrintRun
		if err := rows.Scan(&run.StartedAt, &run.EstMinutes); err != nil {
			return c, err
		}
		c.Running = append(c.Running, run)
	}
	return c, rows.Err()
}

func (s *PrintsStore) ListPrinters(ctx context.Context) ([]Printer, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	rows, err := scoped(s.db).QueryContext(ctx, `
		SELECT id, name, offline, display_order, created_at, updated_at
		FROM printers WHERE hackathon_id = @hackathon_id ORDER BY display_order, lower(name)`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	printers := []Printer{}
	for rows.Next() {
		var p Printer
		if err := rows.Scan(&p.ID, &p.Name, &p.Offline, &p.DisplayOrder, &p.CreatedAt, &p.UpdatedAt); err != nil {
			return nil, err
		}
		printers = append(printers, p)
	}
	return printers, rows.Err()
}

func (s *PrintsStore) CreatePrinter(ctx context.Context, p *Printer) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	return scoped(s.db).QueryRowContext(ctx, `
		INSERT INTO printers (hackathon_id, name, offline, display_order) VALUES (@hackathon_id, $1, $2, $3)
		RETURNING id, created_at, updated_at
	`, p.Name, p.Offline, p.DisplayOrder).Scan(&p.ID, &p.CreatedAt, &p.UpdatedAt)
}

func (s *PrintsStore) UpdatePrinter(ctx context.Context, p *Printer) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	err := scoped(s.db).QueryRowContext(ctx, `
		UPDATE printers SET name = $1, offline = $2, display_order = $3 WHERE id = $4 AND hackathon_id = @hackathon_id
		RETURNING created_at, updated_at
	`, p.Name, p.Offline, p.DisplayOrder, p.ID).Scan(&p.CreatedAt, &p.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNotFound
	}
	return err
}

// DeletePrinter removes a printer that isn't running a job. Past jobs keep
// their history without it.
func (s *PrintsStore) DeletePrinter(ctx context.Context, id string) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	result, err := scoped(s.db).ExecContext(ctx, `
		DELETE FROM printers p WHERE p.id = $1 AND p.hackathon_id = @hackathon_id
		  AND NOT EXISTS (SELECT 1 FROM print_jobs j WHERE j.printer_id = p.id AND j.status = 'printing')
	`, id)
	if err != nil {
		return err
	}
	if n, err := result.RowsAffected(); err != nil {
		return err
	} else if n > 0 {
		return nil
	}
	var exists bool
	if err := scoped(s.db).QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM printers WHERE id = $1 AND hackathon_id = @hackathon_id)`, id).Scan(&exists); err != nil {
		return err
	}
	if !exists {
		return ErrNotFound
	}
	return ErrPrinterBusy
}
