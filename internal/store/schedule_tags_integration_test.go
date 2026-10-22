package store

import (
	"context"
	"errors"
	"reflect"
	"testing"
	"time"
)

func TestIntegrationScheduleTagsFollowEvents(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	ctx := context.Background()

	if _, err := db.ExecContext(ctx, `TRUNCATE schedule_tags, schedule CASCADE`); err != nil {
		t.Fatal(err)
	}

	tags := &ScheduleTagsStore{db: db}
	events := &ScheduleStore{db: db}

	food := &ScheduleTag{Name: "Food", Color: "green"}
	hacking := &ScheduleTag{Name: "Hacking", Color: "mint"}
	for _, tag := range []*ScheduleTag{food, hacking} {
		if err := tags.Create(ctx, tag); err != nil {
			t.Fatal(err)
		}
	}
	if hacking.DisplayOrder != food.DisplayOrder+1 {
		t.Fatalf("new tags should append: food %d, hacking %d", food.DisplayOrder, hacking.DisplayOrder)
	}
	if err := tags.Create(ctx, &ScheduleTag{Name: "FOOD", Color: "red"}); !errors.Is(err, ErrConflict) {
		t.Fatalf("case-insensitive duplicate: got %v, want ErrConflict", err)
	}

	start := time.Date(2026, 3, 14, 12, 0, 0, 0, time.UTC)
	lunch := &ScheduleItem{
		EventName: "Lunch", StartTime: start, EndTime: start.Add(time.Hour),
		Tags: StringArray{"Food", "Hacking"},
	}
	// The old free-text tag box let events carry a tag in another case.
	snack := &ScheduleItem{
		EventName: "Snack", StartTime: start.Add(2 * time.Hour), EndTime: start.Add(3 * time.Hour),
		Tags: StringArray{"Hacking", "food"},
	}
	for _, item := range []*ScheduleItem{lunch, snack} {
		if err := events.Create(ctx, item); err != nil {
			t.Fatal(err)
		}
	}

	tagsOf := func() [][]string {
		t.Helper()
		items, err := events.List(ctx)
		if err != nil || len(items) != 2 {
			t.Fatalf("list events: %v (%d items)", err, len(items))
		}
		return [][]string{items[0].Tags, items[1].Tags}
	}

	food.Name, food.Color = "Meals", "yellow"
	if err := tags.Update(ctx, food); err != nil {
		t.Fatal(err)
	}
	if got := tagsOf(); !reflect.DeepEqual(got, [][]string{{"Meals", "Hacking"}, {"Hacking", "Meals"}}) {
		t.Fatalf("rename should follow onto events: got %v", got)
	}

	hacking.Name = "meals"
	if err := tags.Update(ctx, hacking); !errors.Is(err, ErrConflict) {
		t.Fatalf("rename onto another tag: got %v, want ErrConflict", err)
	}

	if err := tags.Delete(ctx, food.ID); err != nil {
		t.Fatal(err)
	}
	if got := tagsOf(); !reflect.DeepEqual(got, [][]string{{"Hacking"}, {"Hacking"}}) {
		t.Fatalf("delete should strip the tag from events: got %v", got)
	}
	if err := tags.Delete(ctx, food.ID); !errors.Is(err, ErrNotFound) {
		t.Fatalf("second delete: got %v, want ErrNotFound", err)
	}
}
