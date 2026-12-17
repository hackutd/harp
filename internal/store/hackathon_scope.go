package store

import (
	"context"
	"database/sql"
	"errors"
	"strconv"
	"strings"
)

type hackathonContextKey struct{}

// ErrNoCurrentHackathon means the hackathons table has no current row, which
// the migrations never leave it in.
var ErrNoCurrentHackathon = errors.New("no current hackathon")

// WithHackathon pins every store call made with ctx to one hackathon. The API
// pins each request; calls without it (background jobs, auth hooks) work in the
// current hackathon.
func WithHackathon(ctx context.Context, hackathonID string) context.Context {
	return context.WithValue(ctx, hackathonContextKey{}, hackathonID)
}

type queryRower interface {
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

type dbtx interface {
	queryRower
	ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error)
}

// hackathonID is the hackathon a query made with ctx belongs to: the one ctx is
// pinned to, else the current one.
func hackathonID(ctx context.Context, q queryRower) (string, error) {
	if id, _ := ctx.Value(hackathonContextKey{}).(string); id != "" {
		return id, nil
	}
	return currentHackathonID(ctx, q)
}

// hackathonParam is how a query names ctx's hackathon; bindHackathon turns it
// into a numbered parameter.
const hackathonParam = "@hackathon_id"

// bindHackathon binds ctx's hackathon as one more parameter after args and
// points every @hackathon_id in query at it, so shared SQL fragments can filter
// by hackathon wherever their own parameters are numbered. A query without one
// (a fragment left out) comes back as is: Postgres refuses an unused parameter.
func bindHackathon(ctx context.Context, q queryRower, query string, args ...any) (string, []any, error) {
	if !strings.Contains(query, hackathonParam) {
		return query, args, nil
	}
	hid, err := hackathonID(ctx, q)
	if err != nil {
		return "", nil, err
	}
	args = append(args, hid)
	return strings.ReplaceAll(query, hackathonParam, "$"+strconv.Itoa(len(args))), args, nil
}

func currentHackathonID(ctx context.Context, q queryRower) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	var id string
	err := q.QueryRowContext(ctx, `SELECT id FROM hackathons WHERE is_current`).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return "", ErrNoCurrentHackathon
	}
	return id, err
}
