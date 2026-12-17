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
