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
		got, err := notifs.ListSentForRole(ctx, viewer, 50)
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
