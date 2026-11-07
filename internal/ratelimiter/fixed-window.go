package ratelimiter

import (
	"sync"
	"time"
)

type bucket struct {
	count   int
	resetAt time.Time
}

// FixedWindowLimiter allows up to limit requests per key in each window.
// Windows are reset lazily on the next request for the key, and expired keys
// are swept from the map at most once per window, so no per-key goroutines
// are spawned.
type FixedWindowLimiter struct {
	mu        sync.Mutex
	clients   map[string]*bucket
	limit     int
	window    time.Duration
	nextSweep time.Time
	now       func() time.Time
}

func NewFixedWindowLimiter(limit int, window time.Duration) *FixedWindowLimiter {
	return &FixedWindowLimiter{
		clients: make(map[string]*bucket),
		limit:   limit,
		window:  window,
		now:     time.Now,
	}
}

func (rl *FixedWindowLimiter) Allow(key string) (bool, time.Duration) {
	now := rl.now()

	rl.mu.Lock()
	defer rl.mu.Unlock()

	if !now.Before(rl.nextSweep) {
		rl.sweep(now)
	}

	w, ok := rl.clients[key]
	if !ok || !now.Before(w.resetAt) {
		w = &bucket{resetAt: now.Add(rl.window)}
		rl.clients[key] = w
	}

	if w.count >= rl.limit {
		return false, w.resetAt.Sub(now)
	}
	w.count++
	return true, 0
}

// sweep drops every expired bucket. Caller must hold mu.
func (rl *FixedWindowLimiter) sweep(now time.Time) {
	for key, w := range rl.clients {
		if !now.Before(w.resetAt) {
			delete(rl.clients, key)
		}
	}
	rl.nextSweep = now.Add(rl.window)
}

// Reserve is Allow for callers that also show the budget to the user, with
// the limit given per call so it can follow a setting that changes at run
// time; the limiter's own limit is not used. It consumes one request for key
// when allowed and reports how many remain in the current window and when
// that window resets. A denied call consumes nothing and reports zero
// remaining.
func (rl *FixedWindowLimiter) Reserve(key string, limit int) (allowed bool, remaining int, resetAt time.Time) {
	now := rl.now()

	rl.mu.Lock()
	defer rl.mu.Unlock()

	if !now.Before(rl.nextSweep) {
		rl.sweep(now)
	}

	w, ok := rl.clients[key]
	if !ok || !now.Before(w.resetAt) {
		w = &bucket{resetAt: now.Add(rl.window)}
		rl.clients[key] = w
	}

	if w.count >= limit {
		return false, 0, w.resetAt
	}
	w.count++
	return true, limit - w.count, w.resetAt
}

// Peek reports what is left of key's budget under limit without spending
// any: the count left in the current window and when it resets, or ok false
// when no window is open, meaning the whole limit is there.
func (rl *FixedWindowLimiter) Peek(key string, limit int) (remaining int, resetAt time.Time, ok bool) {
	now := rl.now()

	rl.mu.Lock()
	defer rl.mu.Unlock()

	w, found := rl.clients[key]
	if !found || !now.Before(w.resetAt) {
		return limit, time.Time{}, false
	}
	return max(limit-w.count, 0), w.resetAt, true
}

// Release gives back one request that Reserve granted for key, as long as the
// window Reserve reported (resetAt) is still the current one. It lets callers
// refund work that never happened, such as a failed upstream call.
func (rl *FixedWindowLimiter) Release(key string, resetAt time.Time) {
	rl.mu.Lock()
	defer rl.mu.Unlock()

	if w, ok := rl.clients[key]; ok && w.resetAt.Equal(resetAt) && w.count > 0 {
		w.count--
	}
}
