package ratelimiter

import (
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func newTestLimiter(limit int, window time.Duration) (*FixedWindowLimiter, *time.Time) {
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	rl := NewFixedWindowLimiter(limit, window)
	rl.now = func() time.Time { return now }
	return rl, &now
}

func TestFixedWindowLimiter_AllowsUpToLimit(t *testing.T) {
	rl, _ := newTestLimiter(3, time.Second)

	for i := 0; i < 3; i++ {
		if ok, _ := rl.Allow("k"); !ok {
			t.Fatalf("request %d should be allowed", i+1)
		}
	}
	if ok, _ := rl.Allow("k"); ok {
		t.Fatal("request over the limit should be denied")
	}
	if ok, _ := rl.Allow("other"); !ok {
		t.Fatal("a different key must have its own budget")
	}
}

func TestFixedWindowLimiter_RetryAfterIsTimeLeftInWindow(t *testing.T) {
	rl, now := newTestLimiter(1, 5*time.Second)

	rl.Allow("k")
	*now = now.Add(2 * time.Second)

	ok, retry := rl.Allow("k")
	if ok {
		t.Fatal("expected denial")
	}
	if retry != 3*time.Second {
		t.Fatalf("retry-after = %v, want 3s", retry)
	}
}

func TestFixedWindowLimiter_ResetsAfterWindow(t *testing.T) {
	rl, now := newTestLimiter(1, time.Second)

	rl.Allow("k")
	if ok, _ := rl.Allow("k"); ok {
		t.Fatal("expected denial inside the window")
	}

	*now = now.Add(time.Second)
	if ok, _ := rl.Allow("k"); !ok {
		t.Fatal("expected a fresh budget once the window elapsed")
	}
}

func TestFixedWindowLimiter_SweepsExpiredKeys(t *testing.T) {
	rl, now := newTestLimiter(1, time.Second)

	for _, k := range []string{"a", "b", "c"} {
		rl.Allow(k)
	}
	if got := len(rl.clients); got != 3 {
		t.Fatalf("len(clients) = %d, want 3", got)
	}

	*now = now.Add(time.Second)
	rl.Allow("d")

	rl.mu.Lock()
	defer rl.mu.Unlock()
	if got := len(rl.clients); got != 1 {
		t.Fatalf("len(clients) = %d after sweep, want 1 (only the live key)", got)
	}
	if _, ok := rl.clients["d"]; !ok {
		t.Fatal("live key must survive the sweep")
	}
}

func TestFixedWindowLimiter_ConcurrentRequestsNeverExceedLimit(t *testing.T) {
	const limit, workers, perWorker = 50, 32, 100
	rl := NewFixedWindowLimiter(limit, time.Minute)

	var allowed atomic.Int64
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			for j := 0; j < perWorker; j++ {
				if ok, _ := rl.Allow("shared"); ok {
					allowed.Add(1)
				}
			}
		}()
	}
	close(start)
	wg.Wait()

	if got := allowed.Load(); got != limit {
		t.Fatalf("allowed %d requests, want exactly %d", got, limit)
	}
}

func TestFixedWindowLimiter_ReserveReportsRemainingAndReset(t *testing.T) {
	rl, now := newTestLimiter(2, 30*time.Minute)
	start := *now

	ok, remaining, resetAt := rl.Reserve("k", 2)
	if !ok || remaining != 1 || !resetAt.Equal(start.Add(30*time.Minute)) {
		t.Fatalf("first reserve = (%v, %d, %v), want (true, 1, window end)", ok, remaining, resetAt)
	}

	*now = now.Add(10 * time.Minute)
	if ok, remaining, _ = rl.Reserve("k", 2); !ok || remaining != 0 {
		t.Fatalf("second reserve = (%v, %d), want (true, 0)", ok, remaining)
	}
	ok, remaining, resetAt = rl.Reserve("k", 2)
	if ok || remaining != 0 || !resetAt.Equal(start.Add(30*time.Minute)) {
		t.Fatalf("over-limit reserve = (%v, %d, %v), want (false, 0, window end)", ok, remaining, resetAt)
	}
	if ok, _ := rl.Allow("k"); ok {
		t.Fatal("Reserve and Allow must share the same bucket")
	}

	*now = start.Add(30 * time.Minute)
	if ok, remaining, _ = rl.Reserve("k", 2); !ok || remaining != 1 {
		t.Fatalf("reserve after reset = (%v, %d), want (true, 1)", ok, remaining)
	}
}

func TestFixedWindowLimiter_ReleaseRefundsOnlyTheSameWindow(t *testing.T) {
	rl, now := newTestLimiter(2, 30*time.Minute)
	start := *now

	_, _, resetAt := rl.Reserve("k", 2)
	rl.Reserve("k", 2)
	rl.Release("k", resetAt)
	if ok, remaining, _ := rl.Reserve("k", 2); !ok || remaining != 0 {
		t.Fatalf("reserve after release = (%v, %d), want (true, 0)", ok, remaining)
	}

	// A refund for an earlier window must not credit the new one.
	*now = start.Add(30 * time.Minute)
	_, _, next := rl.Reserve("k", 2)
	rl.Reserve("k", 2)
	rl.Release("k", resetAt)
	if ok, _, _ := rl.Reserve("k", 2); ok {
		t.Fatal("a stale release must not refund the current window")
	}
	rl.Release("k", next)
	if ok, _, _ := rl.Reserve("k", 2); !ok {
		t.Fatal("release for the current window must refund it")
	}
}

func TestFixedWindowLimiter_ReserveFollowsALimitChangedMidWindow(t *testing.T) {
	rl, _ := newTestLimiter(2, time.Hour)

	rl.Reserve("k", 2)
	rl.Reserve("k", 2)
	if ok, _, _ := rl.Reserve("k", 2); ok {
		t.Fatal("the budget of 2 should be spent")
	}
	// A super admin raises the budget: the same window gets the difference.
	if ok, remaining, _ := rl.Reserve("k", 3); !ok || remaining != 0 {
		t.Fatalf("reserve after raising to 3 = (%v, %d), want (true, 0)", ok, remaining)
	}
	// Lowering it below what was already spent locks the window.
	if ok, remaining, _ := rl.Reserve("k", 1); ok || remaining != 0 {
		t.Fatalf("reserve after lowering to 1 = (%v, %d), want (false, 0)", ok, remaining)
	}
}

func TestFixedWindowLimiter_PeekSpendsNothing(t *testing.T) {
	rl, now := newTestLimiter(0, time.Hour)
	start := *now

	if remaining, _, ok := rl.Peek("k", 3); ok || remaining != 3 {
		t.Fatalf("peek with no window = (%d, %v), want (3, false)", remaining, ok)
	}
	rl.Reserve("k", 3)
	remaining, resetAt, ok := rl.Peek("k", 3)
	if !ok || remaining != 2 || !resetAt.Equal(start.Add(time.Hour)) {
		t.Fatalf("peek after one reserve = (%d, %v, %v), want (2, window end, true)", remaining, resetAt, ok)
	}
	if remaining, _, _ := rl.Peek("k", 3); remaining != 2 {
		t.Fatalf("peeking twice spent the budget: %d left", remaining)
	}
	if remaining, _, _ := rl.Peek("k", 0); remaining != 0 {
		t.Fatalf("a lowered limit must not go negative, got %d", remaining)
	}
	*now = start.Add(time.Hour)
	if _, _, ok := rl.Peek("k", 3); ok {
		t.Fatal("an expired window must read as no window")
	}
}
