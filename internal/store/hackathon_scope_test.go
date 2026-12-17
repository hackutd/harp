package store

import (
	"context"
	"reflect"
	"testing"
)

func TestBindHackathon(t *testing.T) {
	ctx := WithHackathon(context.Background(), "h1")

	query, args, err := bindHackathon(ctx, nil, `SELECT 1 WHERE a = $1 AND h = @hackathon_id OR g = @hackathon_id`, "x")
	if err != nil {
		t.Fatal(err)
	}
	if want := `SELECT 1 WHERE a = $1 AND h = $2 OR g = $2`; query != want {
		t.Errorf("query = %q, want %q", query, want)
	}
	if want := []any{"x", "h1"}; !reflect.DeepEqual(args, want) {
		t.Errorf("args = %v, want %v", args, want)
	}

	// Without the token nothing is bound: Postgres refuses an unused parameter.
	query, args, err = bindHackathon(ctx, nil, `SELECT $1`, "x")
	if err != nil || query != `SELECT $1` || !reflect.DeepEqual(args, []any{"x"}) {
		t.Errorf("untouched query = (%q, %v, %v)", query, args, err)
	}
}

func TestScopedBind(t *testing.T) {
	s := scoped(nil)

	query, args := s.bind(WithHackathon(context.Background(), "h1"), `SELECT $1 WHERE h = @hackathon_id`, []any{"x"})
	if want := `SELECT $1 WHERE h = $2`; query != want || !reflect.DeepEqual(args, []any{"x", "h1"}) {
		t.Errorf("pinned = (%q, %v)", query, args)
	}

	query, args = s.bind(context.Background(), `SELECT $1 WHERE h = @hackathon_id`, []any{"x"})
	if want := `SELECT $1 WHERE h = (SELECT id FROM hackathons WHERE is_current)`; query != want || !reflect.DeepEqual(args, []any{"x"}) {
		t.Errorf("unpinned = (%q, %v)", query, args)
	}
}
