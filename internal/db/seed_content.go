package db

import (
	"database/sql"
	"fmt"
	"log"
	"time"

	"github.com/hackutd/harp/internal/store"
)

// seedContent fills the tables the marketing and event pages read: schedule,
// sponsors, FAQs, plus the notification queue and the push subscriptions that
// give it a non-zero recipient count.
func seedContent(db *sql.DB, superAdminIDs []string, apps []seededApp, tl timeline) {
	scheduleIDs := seedSchedule(db, tl)
	seedSponsors(db)
	seedFAQs(db)
	seedChatStarters(db)
	seedScheduledNotifications(db, superAdminIDs, scheduleIDs, tl)
	seedPushSubscriptions(db, superAdminIDs, apps)
}

func seedSchedule(db *sql.DB, tl timeline) []string {
	tx := mustBegin(db)

	// Production's sixth tag; the migrations seed the other five.
	mustExec(tx, "insert schedule tag", `
		INSERT INTO schedule_tags (name, color, display_order)
		VALUES ('Optional', 'yellow', 5)
		ON CONFLICT DO NOTHING`)

	y, m, d := tl.eventStart.Date()
	ids := make([]string, 0, len(scheduleTemplate))
	for _, item := range scheduleTemplate {
		start := time.Date(y, m, d+item.Day, item.Hour, item.Min, 0, 0, eventZone)
		end := start.Add(time.Duration(item.DurationMins) * time.Minute)

		var id string
		err := tx.QueryRow(`
			INSERT INTO schedule (event_name, start_time, end_time, location, tags)
			VALUES ($1, $2, $3, $4, $5)
			RETURNING id`,
			item.Name, start, end, item.Location, store.StringArray(item.Tags),
		).Scan(&id)
		if err != nil {
			log.Fatalf("failed to insert schedule item %q: %v", item.Name, err)
		}
		ids = append(ids, id)
	}

	mustCommit(tx, "schedule")
	log.Printf("  inserted %d schedule items", len(ids))
	return ids
}

func seedSponsors(db *sql.DB) {
	tx := mustBegin(db)

	for i, s := range sponsorTemplate {
		mustExec(tx, "insert sponsor", `
			INSERT INTO sponsors (name, tier, logo_data, logo_content_type, website_url, description, display_order)
			VALUES ($1, $2, $3, 'image/png', $4, $5, $6)`,
			s.Name, s.Tier, sponsorLogos[s.Logo], s.WebsiteURL, s.Description, (i+1)*10)
	}

	mustCommit(tx, "sponsors")
	log.Printf("  inserted %d sponsors", len(sponsorTemplate))
}

func seedFAQs(db *sql.DB) {
	tx := mustBegin(db)

	for i, f := range faqTemplate {
		mustExec(tx, "insert faq",
			`INSERT INTO faqs (question, answer, display_order) VALUES ($1, $2, $3)`,
			f.Question, f.Answer, (i+1)*10)
	}

	mustCommit(tx, "faqs")
	log.Printf("  inserted %d faqs", len(faqTemplate))
}

// Production's two starter questions, the most the Chatbot page allows. The
// Wi-Fi password is a stand-in: the real one is not for a public repo.
var chatStarterTemplate = []struct{ Question, Answer string }{
	{"What's the wifi and how do I join?", "If you are a UTD student, you can connect to CometNet, but if you are not, you should connect to the network named HackUTD using the password hackutd-demo"},
	{"When does hacking start and end?", "Hacking starts at 12:00 PM on the first day and ends at 12:00 PM (noon) on the second. Happy hacking!"},
}

func seedChatStarters(db *sql.DB) {
	tx := mustBegin(db)

	for i, s := range chatStarterTemplate {
		mustExec(tx, "insert chat starter",
			`INSERT INTO chat_starters (question, answer, display_order) VALUES ($1, $2, $3)`,
			s.Question, s.Answer, i)
	}

	mustCommit(tx, "chat starters")
	log.Printf("  inserted %d chat starters", len(chatStarterTemplate))
}

type seedNotification struct {
	Title string
	Body  string
	URL   *string
	// Role is nil for "everyone".
	Role *string
	// OffsetHours is relative to the event start; negative values are already
	// sent, positive ones are still queued.
	OffsetHours float64
	Sent        bool
	// LinkSchedule ties the row to a schedule item, which is what
	// POST /superadmin/notifications/from-schedule produces.
	LinkSchedule int
}

// Offsets count from 6 AM on the first day; links index scheduleTemplate.
var notificationTemplate = []seedNotification{
	{"Check-in is open", "Head to ECSW with your student ID to grab your badge.", nil, ptr("hacker"), 2, true, 1},
	{"Opening ceremony starts in 15 minutes", "ATEC Auditorium. Come find a seat.", nil, nil, 4.5, true, 5},
	{"Volunteer shift change", "Second shift, please check in with the ops desk.", nil, ptr("admin"), 5, true, -1},
	{"Hacking starts in 15 minutes", "The clock starts at noon. Lunch follows in the ECSW Courtyard.", nil, nil, 5.75, true, 6},

	{"MLH workshop starting", "Head to ECSW 1.355.", ptr("https://example.com/mlh-workshop"), ptr("hacker"), 13, false, 17},
	{"Dinner is served", "Dinner presented by AT&T is out in the ECSW Atrium.", nil, ptr("hacker"), 13.5, false, 18},
	{"Initial Devpost deadline in 15 minutes", "Get a draft submission in. You can keep editing until noon tomorrow.", nil, ptr("hacker"), 16.75, false, 22},
	{"Midnight snack", "In the ECSW Atrium while it lasts.", nil, ptr("hacker"), 17.5, false, 23},
	{"Breakfast", "Breakfast is out in the ECSW Atrium, and the coffee cart is open.", nil, ptr("hacker"), 27, false, 27},
	{"Submissions close in one hour", "Get your Devpost entry in. The deadline is hard.", nil, ptr("hacker"), 29, false, 30},
	{"Judges briefing", "ECSW, back corner. Rubrics will be handed out.", nil, ptr("admin"), 30.5, false, -1},
	{"Closing ceremony", "ATEC Auditorium. Finalist demos, then prizes.", nil, nil, 34.75, false, 34},
}

func seedScheduledNotifications(db *sql.DB, superAdminIDs, scheduleIDs []string, tl timeline) {
	tx := mustBegin(db)

	for _, n := range notificationTemplate {
		scheduledAt := tl.eventStart.Add(time.Duration(n.OffsetHours * float64(time.Hour)))

		var sentAt *time.Time
		recipients := 0
		if n.Sent {
			sentAt = ptr(scheduledAt.Add(time.Duration(rng.Intn(90)) * time.Second))
			recipients = 30 + rng.Intn(90)
		}

		var scheduleID *string
		if n.LinkSchedule >= 0 && n.LinkSchedule < len(scheduleIDs) {
			scheduleID = &scheduleIDs[n.LinkSchedule]
		}

		mustExec(tx, "insert scheduled notification", `
			INSERT INTO scheduled_notifications
				(title, body, url, target_role, scheduled_at, sent_at, recipient_count, schedule_id, created_by)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
			n.Title, n.Body, n.URL, n.Role, scheduledAt, sentAt, recipients,
			scheduleID, superAdminIDs[0])
	}

	mustCommit(tx, "scheduled notifications")
	log.Printf("  inserted %d scheduled notifications", len(notificationTemplate))
}

// seedPushSubscriptions gives the notification recipient preview something to
// count. The endpoints are fabricated: the first time the dispatcher actually
// sends, they return 404/410 and it prunes them (cmd/api/dispatcher.go).
func seedPushSubscriptions(db *sql.DB, superAdminIDs []string, apps []seededApp) {
	userAgents := []string{
		"Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15",
		"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/126.0",
		"Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0",
	}

	userIDs := append([]string{}, superAdminIDs...)
	// Confirmed-RSVP hackers are the ones who would realistically have the PWA
	// installed by now.
	for _, app := range apps {
		if app.plan.RSVPStatus == "confirmed" && len(userIDs) < 12 {
			userIDs = append(userIDs, app.UserID)
		}
	}

	tx := mustBegin(db)
	for i, userID := range userIDs {
		mustExec(tx, "insert push subscription", `
			INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
			VALUES ($1, $2, $3, $4, $5)
			ON CONFLICT (endpoint) DO NOTHING`,
			userID,
			fmt.Sprintf("https://fcm.googleapis.com/fcm/send/seed-endpoint-%03d", i),
			fmt.Sprintf("seed-p256dh-key-%03d", i),
			fmt.Sprintf("seed-auth-%03d", i),
			userAgents[i%len(userAgents)])
	}
	mustCommit(tx, "push subscriptions")
	log.Printf("  inserted %d push subscriptions", len(userIDs))
}
