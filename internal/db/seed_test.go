package db

import (
	"testing"
	"time"
)

func TestNewTimelineStraddlesNow(t *testing.T) {
	// Every half hour across a DST change, so both branches and both offsets run.
	base := time.Date(2026, 10, 31, 0, 0, 0, 0, eventZone)
	for i := 0; i < 48*3; i++ {
		now := base.Add(time.Duration(i) * 30 * time.Minute)
		tl := newTimeline(now)

		start, end := tl.eventStart.In(eventZone), tl.eventEnd.In(eventZone)
		if start.Hour() != 6 || start.Minute() != 0 {
			t.Fatalf("now %v: event starts at %v, want 6 AM Central", now, start)
		}
		if end.Hour() != 20 || end.YearDay() != start.YearDay()+1 {
			t.Fatalf("now %v: event ends at %v, want 8 PM the next day", now, end)
		}
		if since := now.Sub(tl.eventStart); since < 5*time.Hour || since > 31*time.Hour {
			t.Fatalf("now %v: %v since the event started, want 6 to 30 hours", now, since)
		}
	}
}
