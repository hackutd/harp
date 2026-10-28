package store

import (
	"context"
	"slices"
	"testing"
)

// TestIntegrationNotificationRoleTargeting pins the role hierarchy both the push
// fan-out and the in-app feed rely on: it comes from user_role's enum order, so a
// reordered or newly added role would silently change who gets notified.
func TestIntegrationNotificationRoleTargeting(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	ctx := context.Background()

	// One user per role, each with one subscription whose endpoint is its role, and
	// one sent notification per target (titled by target) plus one for everyone.
	stmts := []string{
		`TRUNCATE push_subscriptions, scheduled_notifications, users CASCADE`,
		`INSERT INTO users (supertokens_user_id, email, role)
		 SELECT 'st-' || r, r || '@example.com', r::user_role
		 FROM unnest(ARRAY['hacker', 'admin', 'super_admin', 'sponsor']) AS r`,
		`INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth)
		 SELECT id, role::text, 'p', 'a' FROM users`,
		`INSERT INTO scheduled_notifications (title, body, target_role, scheduled_at, sent_at, created_by)
		 SELECT coalesce(t::text, 'all'), '', t, now(), now(), (SELECT id FROM users WHERE role = 'super_admin')
		 FROM unnest(ARRAY['hacker', 'admin', 'super_admin', NULL]::user_role[]) AS t`,
	}
	for _, s := range stmts {
		if _, err := db.ExecContext(ctx, s); err != nil {
			t.Fatalf("seed failed: %v\n%s", err, s)
		}
	}

	subs := &PushSubscriptionsStore{db: db}
	notifs := &ScheduledNotificationsStore{db: db}

	pushTargets := map[UserRole][]string{
		RoleHacker:     {"admin", "hacker", "super_admin"},
		RoleAdmin:      {"admin", "super_admin"},
		RoleSuperAdmin: {"super_admin"},
	}
	for target, want := range pushTargets {
		got, err := subs.ListByRole(ctx, &target)
		if err != nil {
			t.Fatal(err)
		}
		var endpoints []string
		for _, s := range got {
			endpoints = append(endpoints, s.Endpoint)
		}
		slices.Sort(endpoints)
		if !slices.Equal(endpoints, want) {
			t.Errorf("push for %s: got %v, want %v", target, endpoints, want)
		}
	}

	feeds := map[UserRole][]string{
		RoleHacker:     {"all", "hacker"},
		RoleAdmin:      {"admin", "all", "hacker"},
		RoleSuperAdmin: {"admin", "all", "hacker", "super_admin"},
		RoleSponsor:    {"all"},
	}
	for viewer, want := range feeds {
		got, err := notifs.ListSentForUser(ctx, viewer, nil, 50)
		if err != nil {
			t.Fatal(err)
		}
		var titles []string
		for _, n := range got {
			titles = append(titles, n.Title)
		}
		slices.Sort(titles)
		if !slices.Equal(titles, want) {
			t.Errorf("feed for %s: got %v, want %v", viewer, titles, want)
		}
	}
}

// TestIntegrationNotificationMealGroupTargeting checks that a meal-group
// notification reaches only hackers in that group, both as a push and in the
// feed, and that the role-wide ones are unaffected.
func TestIntegrationNotificationMealGroupTargeting(t *testing.T) {
	db := integrationDB(t)
	defer db.Close()
	ctx := context.Background()

	// Hackers in groups A and B, one with no group yet, and an admin. Each has one
	// subscription whose endpoint is its email local part.
	stmts := []string{
		`TRUNCATE push_subscriptions, scheduled_notifications, applications, users CASCADE`,
		`INSERT INTO users (supertokens_user_id, email, role) VALUES
		 ('st-a', 'hacker-a@example.com', 'hacker'),
		 ('st-b', 'hacker-b@example.com', 'hacker'),
		 ('st-none', 'hacker-none@example.com', 'hacker'),
		 ('st-admin', 'admin@example.com', 'admin')`,
		`INSERT INTO applications (user_id, status, responses, meal_group)
		 SELECT id, 'accepted', '{}', CASE email
		     WHEN 'hacker-a@example.com' THEN 'A'
		     WHEN 'hacker-b@example.com' THEN 'B' END
		 FROM users WHERE role = 'hacker'`,
		`INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth)
		 SELECT id, split_part(email::text, '@', 1), 'p', 'a' FROM users`,
		`INSERT INTO scheduled_notifications (title, body, target_role, target_meal_group, scheduled_at, sent_at)
		 VALUES ('lunch-a', '', 'hacker', 'A', now(), now()),
		        ('hackers', '', 'hacker', NULL, now(), now())`,
	}
	for _, s := range stmts {
		if _, err := db.ExecContext(ctx, s); err != nil {
			t.Fatalf("seed failed: %v\n%s", err, s)
		}
	}

	subs := &PushSubscriptionsStore{db: db}
	notifs := &ScheduledNotificationsStore{db: db}

	got, err := subs.ListByMealGroup(ctx, "A")
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 || got[0].Endpoint != "hacker-a" {
		t.Errorf("push for group A: got %v, want only hacker-a", got)
	}

	groupA, groupB := "A", "B"
	feeds := []struct {
		name      string
		role      UserRole
		mealGroup *string
		want      []string
	}{
		{"hacker in A", RoleHacker, &groupA, []string{"hackers", "lunch-a"}},
		{"hacker in B", RoleHacker, &groupB, []string{"hackers"}},
		{"hacker with no group", RoleHacker, nil, []string{"hackers"}},
		{"admin", RoleAdmin, nil, []string{"hackers"}},
	}
	for _, f := range feeds {
		got, err := notifs.ListSentForUser(ctx, f.role, f.mealGroup, 50)
		if err != nil {
			t.Fatal(err)
		}
		var titles []string
		for _, n := range got {
			titles = append(titles, n.Title)
		}
		slices.Sort(titles)
		if !slices.Equal(titles, f.want) {
			t.Errorf("feed for %s: got %v, want %v", f.name, titles, f.want)
		}
	}

	pending, err := notifs.PendingMealGroups(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(pending) != 0 {
		t.Errorf("pending groups with only sent notifications: got %v, want none", pending)
	}
	if _, err := db.ExecContext(ctx, `INSERT INTO scheduled_notifications (title, body, target_role, target_meal_group, scheduled_at)
		VALUES ('dinner-b', '', 'hacker', 'B', now() + interval '1 hour')`); err != nil {
		t.Fatal(err)
	}
	pending, err = notifs.PendingMealGroups(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(pending, []string{"B"}) {
		t.Errorf("pending groups: got %v, want [B]", pending)
	}
}
