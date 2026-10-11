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
// (never draft) applications whose ConsentField checkbox is ticked, narrowed by
// the optional search, check-in and field filters.
type SponsorApplicantQuery struct {
	ConsentField string
	Search       *string
	CheckedIn    *bool
	Filters      []SponsorFieldFilter
}

// SponsorApplicant is one applicant as a sponsor sees it. Responses holds every
// answer; the handler strips the fields sponsors may not see.
type SponsorApplicant struct {
	ID         string         `json:"id"`
	FirstName  *string        `json:"first_name"`
	LastName   *string        `json:"last_name"`
	Email      string         `json:"email"`
	HasResume  bool           `json:"has_resume"`
	CheckedIn  bool           `json:"checked_in"`
	Responses  map[string]any `json:"responses"`
	ResumePath *string        `json:"-"`
	CreatedAt  time.Time      `json:"-"`
}

type SponsorApplicantListResult struct {
	Applicants []SponsorApplicant `json:"applicants"`
	NextCursor *string            `json:"next_cursor,omitempty"`
	PrevCursor *string            `json:"prev_cursor,omitempty"`
	HasMore    bool               `json:"has_more"`
}

const sponsorApplicantCols = `
	SELECT a.id, a.responses->>'first_name', a.responses->>'last_name', u.email,
	       a.resume_path,
	       EXISTS (SELECT 1 FROM scans s
	               WHERE s.user_id = a.user_id
	                 AND s.scan_type IN (` + checkInScanTypesSQL + `)),
	       a.responses, a.created_at
	FROM applications a
	INNER JOIN users u ON a.user_id = u.id`

// sponsorConds builds the WHERE predicates for q. Every field key and value is
// bound as a parameter, never spliced into the SQL.
func sponsorConds(q SponsorApplicantQuery, param func(any) string) []string {
	conds := []string{"a.status <> 'draft'"}
	if q.ConsentField == "" {
		// No consent field configured: nobody has agreed to be shown.
		return append(conds, "FALSE")
	}
	conds = append(conds, "a.responses->>"+param(q.ConsentField)+"::text = 'true'")

	if q.Search != nil {
		p := param(*q.Search) + "::text"
		conds = append(conds, fmt.Sprintf(`(
			u.email ILIKE '%%' || %s || '%%'
			OR a.responses->>'first_name' ILIKE '%%' || %s || '%%'
			OR a.responses->>'last_name' ILIKE '%%' || %s || '%%'
		)`, p, p, p))
	}
	if q.CheckedIn != nil {
		checkedIn := `EXISTS (SELECT 1 FROM scans s
			WHERE s.user_id = a.user_id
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

func scanSponsorApplicants(rows *sql.Rows) ([]SponsorApplicant, error) {
	items := []SponsorApplicant{}
	for rows.Next() {
		var item SponsorApplicant
		var responses []byte
		if err := rows.Scan(&item.ID, &item.FirstName, &item.LastName, &item.Email,
			&item.ResumePath, &item.CheckedIn, &responses, &item.CreatedAt); err != nil {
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
		LIMIT %s`, sponsorApplicantCols, strings.Join(conds, " AND "), orderDir, orderDir, param(limit+1))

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

// ListAllForSponsor returns every applicant q selects, up to max, for exports.
func (s *ApplicationsStore) ListAllForSponsor(ctx context.Context, q SponsorApplicantQuery, max int) ([]SponsorApplicant, error) {
	ctx, cancel := context.WithTimeout(ctx, 2*QueryTimeoutDuration)
	defer cancel()

	args := []any{}
	param := func(v any) string {
		args = append(args, v)
		return fmt.Sprintf("$%d", len(args))
	}
	conds := sponsorConds(q, param)
	query := fmt.Sprintf(`%s
		WHERE %s
		ORDER BY a.responses->>'last_name', a.responses->>'first_name', a.id
		LIMIT %s`, sponsorApplicantCols, strings.Join(conds, " AND "), param(max))

	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanSponsorApplicants(rows)
}

// GetForSponsor returns one applicant, or ErrNotFound when it is a draft or
// has not consented to sponsor sharing.
func (s *ApplicationsStore) GetForSponsor(ctx context.Context, id string, consentField string) (*SponsorApplicant, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	args := []any{}
	param := func(v any) string {
		args = append(args, v)
		return fmt.Sprintf("$%d", len(args))
	}
	conds := sponsorConds(SponsorApplicantQuery{ConsentField: consentField}, param)
	conds = append(conds, "a.id = "+param(id)+"::uuid")

	rows, err := s.db.QueryContext(ctx, sponsorApplicantCols+" WHERE "+strings.Join(conds, " AND "), args...)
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
