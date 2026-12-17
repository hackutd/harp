package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"strings"
	"time"
)

// Sponsor filter operators. The handler picks the one a field's type allows.
const (
	SponsorOpIn       = "in"       // select: answer is one of Values
	SponsorOpAny      = "any"      // multi_select: answer contains any of Values
	SponsorOpContains = "contains" // text: answer contains Values[0]
	SponsorOpRange    = "range"    // number: Min <= answer <= Max
	SponsorOpChecked  = "checked"  // checkbox: answer is (Values[0] == "true")
)

// SponsorFieldFilter narrows sponsor results on one application answer.
type SponsorFieldFilter struct {
	Field  string   `json:"field"`
	Op     string   `json:"op"`
	Values []string `json:"values,omitempty"`
	Min    *float64 `json:"min,omitempty"`
	Max    *float64 `json:"max,omitempty"`
}

// SponsorApplicantQuery selects the applicants a sponsor sees: submitted
// (never draft) applications whose ConsentField checkbox is ticked or that were
// shared at SponsorID's booth, narrowed by the optional search, check-in and
// field filters.
type SponsorApplicantQuery struct {
	ConsentField string
	// SponsorID is the viewer's sponsor, whose stars and viewed marks come
	// back on each row. Empty for a super admin preview, which has neither.
	SponsorID   string
	StarredOnly bool
	// BoothOnly narrows to applicants who shared their profile at SponsorID's booth.
	BoothOnly bool
	// Viewed narrows to applicants the team has (true) or has not (false)
	// marked viewed; nil means no narrowing.
	Viewed *bool
	// IDs narrows to a bulk selection; nil means no narrowing.
	IDs []string
	// Search terms: each must appear in the name, email or an answer to one
	// of SearchFields, so "cs junior python" narrows like stacked filters.
	Search       []string
	SearchFields []string
	CheckedIn    *bool
	Filters      []SponsorFieldFilter
	// PriorityOnly narrows to applications submitted by PriorityDeadline.
	// With no deadline set nobody is priority, so it then matches nothing.
	PriorityOnly     bool
	PriorityDeadline *time.Time
	// Status narrows to one review status, unreleased decisions included;
	// empty means every non-draft status.
	Status ApplicationStatus
}

// SponsorApplicant is one applicant as a sponsor sees it. Responses holds every
// answer; the handler strips the fields sponsors may not see.
type SponsorApplicant struct {
	ID        string         `json:"id"`
	FirstName *string        `json:"first_name"`
	LastName  *string        `json:"last_name"`
	Email     string         `json:"email"`
	HasResume bool           `json:"has_resume"`
	CheckedIn bool           `json:"checked_in"`
	Starred   bool           `json:"starred"`
	Viewed    bool           `json:"viewed"`
	Responses map[string]any `json:"responses"`
	// SubmittedAt lets the portal mark priority applicants against the
	// deadline in the sponsor config.
	SubmittedAt *time.Time `json:"submitted_at"`
	ResumePath  *string    `json:"-"`
	CreatedAt   time.Time  `json:"-"`
}

type SponsorApplicantListResult struct {
	Applicants []SponsorApplicant `json:"applicants"`
	NextCursor *string            `json:"next_cursor,omitempty"`
	PrevCursor *string            `json:"prev_cursor,omitempty"`
	HasMore    bool               `json:"has_more"`
	// TotalCount and ResumeCount cover every applicant the query matches,
	// not just this page: what an export or resume zip would contain.
	TotalCount  int64 `json:"total_count"`
	ResumeCount int64 `json:"resume_count"`
}

// SponsorApplicantStats counts the consented pool for one sponsor's overview.
// Starred and Viewed are the viewing sponsor's own marks.
type SponsorApplicantStats struct {
	Total      int64 `json:"total"`
	WithResume int64 `json:"with_resume"`
	Starred    int64 `json:"starred"`
	Viewed     int64 `json:"viewed"`
}

// sponsorApplicantJoins is the FROM clause every sponsor query shares: the
// applicant, their user, and the viewing sponsor's star and viewed mark. Each
// join hits its table's primary key, so together they cost two index probes
// per row.
func sponsorApplicantJoins(sponsorID string, param func(any) string) string {
	sponsor := "NULLIF(" + param(sponsorID) + "::text, '')::uuid"
	return `
	FROM applications a
	INNER JOIN users u ON a.user_id = u.id
	LEFT JOIN sponsor_applicant_stars st
	       ON st.application_id = a.id
	      AND st.sponsor_id = ` + sponsor + `
	LEFT JOIN sponsor_applicant_views vw
	       ON vw.application_id = a.id
	      AND vw.sponsor_id = ` + sponsor
}

// sponsorApplicantFrom selects applicant rows for scanSponsorApplicants.
func sponsorApplicantFrom(sponsorID string, param func(any) string) string {
	return `
	SELECT a.id, a.responses->>'first_name', a.responses->>'last_name', u.email,
	       a.resume_path,
	       EXISTS (SELECT 1 FROM scans s
	               WHERE s.user_id = a.user_id AND s.hackathon_id = a.hackathon_id
	                 AND s.scan_type IN (` + checkInScanTypesSQL + `)),
	       st.application_id IS NOT NULL,
	       vw.application_id IS NOT NULL,
	       a.responses, a.submitted_at, a.created_at` + sponsorApplicantJoins(sponsorID, param)
}

// sponsorConds builds the WHERE predicates for q. Every field key and value is
// bound as a parameter, never spliced into the SQL. The query goes through
// bindHackathon.
func sponsorConds(q SponsorApplicantQuery, param func(any) string) []string {
	conds := []string{"a.hackathon_id = " + hackathonParam, "a.status <> 'draft'"}
	// Sharing a profile at this sponsor's booth counts as consent to them alone.
	booth := `EXISTS (SELECT 1 FROM sponsor_booth_shares b
		WHERE b.user_id = a.user_id AND b.sponsor_id = NULLIF(` + param(q.SponsorID) + `::text, '')::uuid)`
	switch {
	case q.BoothOnly, q.ConsentField == "":
		conds = append(conds, booth)
	default:
		conds = append(conds, "(a.responses->>"+param(q.ConsentField)+"::text = 'true' OR "+booth+")")
	}

	if len(q.Search) > 0 {
		patterns := make([]string, len(q.Search))
		for i, term := range q.Search {
			patterns[i] = "%" + likeEscaper.Replace(term) + "%"
		}
		fields := q.SearchFields
		if fields == nil {
			fields = []string{}
		}
		// One text per row, built once and matched against every term together.
		// Arrays (multi-selects) come through as JSON text, so "rust" still
		// matches ["Go","Rust"].
		conds = append(conds, fmt.Sprintf(`concat_ws(' ', u.email,
			a.responses->>'first_name', a.responses->>'last_name',
			(SELECT string_agg(r.value, ' ') FROM jsonb_each_text(a.responses) r
			 WHERE r.key = ANY(%s::text[])))
			ILIKE ALL (%s::text[])`, param(fields), param(patterns)))
	}
	if q.StarredOnly {
		conds = append(conds, "st.application_id IS NOT NULL")
	}
	if q.Viewed != nil {
		if *q.Viewed {
			conds = append(conds, "vw.application_id IS NOT NULL")
		} else {
			conds = append(conds, "vw.application_id IS NULL")
		}
	}
	if q.IDs != nil {
		conds = append(conds, "a.id = ANY("+param(q.IDs)+"::uuid[])")
	}
	if q.PriorityOnly {
		if q.PriorityDeadline == nil {
			conds = append(conds, "FALSE")
		} else {
			conds = append(conds, "a.submitted_at <= "+param(*q.PriorityDeadline))
		}
	}
	if q.Status != "" {
		conds = append(conds, "a.status = "+param(q.Status)+"::application_status")
	}
	if q.CheckedIn != nil {
		checkedIn := `EXISTS (SELECT 1 FROM scans s
			WHERE s.user_id = a.user_id AND s.hackathon_id = a.hackathon_id
			  AND s.scan_type IN (` + checkInScanTypesSQL + `))`
		if !*q.CheckedIn {
			checkedIn = "NOT " + checkedIn
		}
		conds = append(conds, checkedIn)
	}

	for _, f := range q.Filters {
		// jsonb ->> is overloaded for text and int, so the key is typed.
		key := param(f.Field) + "::text"
		switch f.Op {
		case SponsorOpIn:
			conds = append(conds, fmt.Sprintf("a.responses->>%s = ANY(%s::text[])", key, param(f.Values)))
		case SponsorOpAny:
			conds = append(conds, fmt.Sprintf("a.responses->%s ?| %s::text[]", key, param(f.Values)))
		case SponsorOpContains:
			conds = append(conds, fmt.Sprintf("a.responses->>%s ILIKE '%%' || %s::text || '%%'", key, param(f.Values[0])))
		case SponsorOpChecked:
			if f.Values[0] == "true" {
				conds = append(conds, fmt.Sprintf("a.responses->>%s = 'true'", key))
			} else {
				conds = append(conds, fmt.Sprintf("COALESCE(a.responses->>%s, '') <> 'true'", key))
			}
		case SponsorOpRange:
			// responses is free text, so only cast values that are numbers.
			num := fmt.Sprintf("(CASE WHEN a.responses->>%s ~ '^-?[0-9]{1,9}(\\.[0-9]+)?$' THEN (a.responses->>%s)::numeric END)", key, key)
			if f.Min != nil {
				conds = append(conds, num+" >= "+param(*f.Min))
			}
			if f.Max != nil {
				conds = append(conds, num+" <= "+param(*f.Max))
			}
		}
	}
	return conds
}

// likeEscaper makes a search term match literally: % and _ are LIKE wildcards.
var likeEscaper = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)

func scanSponsorApplicants(rows *sql.Rows) ([]SponsorApplicant, error) {
	items := []SponsorApplicant{}
	for rows.Next() {
		var item SponsorApplicant
		var responses []byte
		if err := rows.Scan(&item.ID, &item.FirstName, &item.LastName, &item.Email,
			&item.ResumePath, &item.CheckedIn, &item.Starred, &item.Viewed, &responses, &item.SubmittedAt, &item.CreatedAt); err != nil {
			return nil, err
		}
		if err := json.Unmarshal(responses, &item.Responses); err != nil {
			return nil, err
		}
		item.HasResume = item.ResumePath != nil
		items = append(items, item)
	}
	return items, rows.Err()
}

// ListForSponsor pages through the applicants q selects, newest first.
func (s *ApplicationsStore) ListForSponsor(
	ctx context.Context,
	q SponsorApplicantQuery,
	cursor *ApplicationCursor,
	direction PaginationDirection,
	limit int,
) (*SponsorApplicantListResult, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	if limit <= 0 || limit > 100 {
		limit = 50
	}

	args := []any{}
	param := func(v any) string {
		args = append(args, v)
		return fmt.Sprintf("$%d", len(args))
	}
	from := sponsorApplicantFrom(q.SponsorID, param)
	conds := sponsorConds(q, param)

	asc := direction == DirectionBackward && cursor != nil
	orderDir, cmp := "DESC", "<"
	if asc {
		orderDir, cmp = "ASC", ">"
	}
	if cursor != nil {
		conds = append(conds, fmt.Sprintf("(a.created_at, a.id) %s (%s, %s::uuid)",
			cmp, param(cursor.CreatedAt), param(cursor.ID)))
	}

	query := fmt.Sprintf(`%s
		WHERE %s
		ORDER BY a.created_at %s, a.id %s
		LIMIT %s`, from, strings.Join(conds, " AND "), orderDir, orderDir, param(limit+1))
	query, args, err := bindHackathon(ctx, s.db, query, args...)
	if err != nil {
		return nil, err
	}

	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items, err := scanSponsorApplicants(rows)
	if err != nil {
		return nil, err
	}

	hasMore := len(items) > limit
	if hasMore {
		items = items[:limit]
	}
	if asc {
		for i, j := 0, len(items)-1; i < j; i, j = i+1, j-1 {
			items[i], items[j] = items[j], items[i]
		}
	}

	result := &SponsorApplicantListResult{Applicants: items, HasMore: hasMore}
	if result.TotalCount, result.ResumeCount, err = s.countForSponsor(ctx, q); err != nil {
		return nil, err
	}
	if len(items) > 0 {
		first, last := items[0], items[len(items)-1]
		// Same cursor rules as List: backward pages always have a next page,
		// forward pages have a previous one once a cursor was used.
		if asc || hasMore {
			nc := EncodeCursor(last.CreatedAt, last.ID)
			result.NextCursor = &nc
		}
		if (asc && hasMore) || (!asc && cursor != nil) {
			pc := EncodeCursor(first.CreatedAt, first.ID)
			result.PrevCursor = &pc
		}
	}
	return result, nil
}

// countForSponsor counts every applicant q selects, and how many of them
// uploaded a resume, ignoring pagination.
func (s *ApplicationsStore) countForSponsor(ctx context.Context, q SponsorApplicantQuery) (total, withResume int64, err error) {
	args := []any{}
	param := func(v any) string {
		args = append(args, v)
		return fmt.Sprintf("$%d", len(args))
	}
	joins := sponsorApplicantJoins(q.SponsorID, param)
	conds := sponsorConds(q, param)
	query, args, err := bindHackathon(ctx, s.db, `
		SELECT count(*), count(a.resume_path)`+joins+`
		WHERE `+strings.Join(conds, " AND "), args...)
	if err != nil {
		return 0, 0, err
	}
	err = s.db.QueryRowContext(ctx, query, args...).Scan(&total, &withResume)
	return total, withResume, err
}

// ListAllForSponsor returns every applicant q selects, up to max, for exports.
func (s *ApplicationsStore) ListAllForSponsor(ctx context.Context, q SponsorApplicantQuery, max int) ([]SponsorApplicant, error) {
	ctx, cancel := context.WithTimeout(ctx, 2*QueryTimeoutDuration)
	defer cancel()

	args := []any{}
	param := func(v any) string {
		args = append(args, v)
		return fmt.Sprintf("$%d", len(args))
	}
	from := sponsorApplicantFrom(q.SponsorID, param)
	conds := sponsorConds(q, param)
	query := fmt.Sprintf(`%s
		WHERE %s
		ORDER BY a.responses->>'last_name', a.responses->>'first_name', a.id
		LIMIT %s`, from, strings.Join(conds, " AND "), param(max))
	query, args, err := bindHackathon(ctx, s.db, query, args...)
	if err != nil {
		return nil, err
	}

	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanSponsorApplicants(rows)
}

// ListResumesForSponsor returns one part of a resume zip: the applicants q
// selects who uploaded a resume, oldest application first, skipping offset
// rows and returning at most limit. New submissions land at the end, so the
// parts a sponsor already downloaded keep their contents.
func (s *ApplicationsStore) ListResumesForSponsor(ctx context.Context, q SponsorApplicantQuery, offset, limit int) ([]SponsorApplicant, error) {
	ctx, cancel := context.WithTimeout(ctx, 2*QueryTimeoutDuration)
	defer cancel()

	args := []any{}
	param := func(v any) string {
		args = append(args, v)
		return fmt.Sprintf("$%d", len(args))
	}
	from := sponsorApplicantFrom(q.SponsorID, param)
	conds := append(sponsorConds(q, param), "a.resume_path IS NOT NULL")
	query := fmt.Sprintf(`%s
		WHERE %s
		ORDER BY a.created_at, a.id
		LIMIT %s OFFSET %s`, from, strings.Join(conds, " AND "), param(limit), param(offset))
	query, args, err := bindHackathon(ctx, s.db, query, args...)
	if err != nil {
		return nil, err
	}

	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanSponsorApplicants(rows)
}

// StatsForSponsor counts the whole consented pool, with sponsorID's stars and
// viewed marks. An empty sponsorID (a super admin preview) counts neither.
func (s *ApplicationsStore) StatsForSponsor(ctx context.Context, consentField string, sponsorID string) (*SponsorApplicantStats, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	args := []any{}
	param := func(v any) string {
		args = append(args, v)
		return fmt.Sprintf("$%d", len(args))
	}
	joins := sponsorApplicantJoins(sponsorID, param)
	conds := sponsorConds(SponsorApplicantQuery{ConsentField: consentField, SponsorID: sponsorID}, param)

	query, args, err := bindHackathon(ctx, s.db, `
		SELECT count(*),
		       count(a.resume_path),
		       count(st.application_id),
		       count(vw.application_id)`+joins+`
		WHERE `+strings.Join(conds, " AND "), args...)
	if err != nil {
		return nil, err
	}

	var stats SponsorApplicantStats
	err = s.db.QueryRowContext(ctx, query, args...).Scan(&stats.Total, &stats.WithResume, &stats.Starred, &stats.Viewed)
	if err != nil {
		return nil, err
	}
	return &stats, nil
}

// GetForSponsor returns one applicant, with sponsorID's star and viewed mark,
// or ErrNotFound when it is a draft or has not consented to sponsor sharing.
func (s *ApplicationsStore) GetForSponsor(ctx context.Context, id string, consentField string, sponsorID string) (*SponsorApplicant, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	args := []any{}
	param := func(v any) string {
		args = append(args, v)
		return fmt.Sprintf("$%d", len(args))
	}
	from := sponsorApplicantFrom(sponsorID, param)
	conds := sponsorConds(SponsorApplicantQuery{ConsentField: consentField, SponsorID: sponsorID}, param)
	conds = append(conds, "a.id = "+param(id)+"::uuid")

	query, args, err := bindHackathon(ctx, s.db, from+" WHERE "+strings.Join(conds, " AND "), args...)
	if err != nil {
		return nil, err
	}

	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items, err := scanSponsorApplicants(rows)
	if err != nil {
		return nil, err
	}
	if len(items) == 0 {
		return nil, ErrNotFound
	}
	return &items[0], nil
}
