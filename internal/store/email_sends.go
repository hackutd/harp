package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"strings"
	"time"
)

// Audience modes: everyone matching the filters, or a pasted list of addresses.
const (
	AudienceModeFilter = "filter"
	AudienceModeList   = "list"
)

// EmailAudience picks who a send from the Emails page reaches. In filter mode
// every set filter must match, and the application filters only match people
// who have an application; with no filters it is every user. In list mode
// only Emails counts.
type EmailAudience struct {
	Mode string `json:"mode" validate:"required,oneof=filter list"`
	// Statuses are what the hacker sees: draft, submitted (under review, not
	// yet released), or a released decision.
	Statuses   []string     `json:"statuses" validate:"omitempty,dive,oneof=draft submitted accepted waitlisted rejected"`
	RSVP       []RSVPStatus `json:"rsvp" validate:"omitempty,dive,oneof=pending confirmed declined forfeited withdrawn"`
	TravelRSVP []RSVPStatus `json:"travel_rsvp" validate:"omitempty,dive,oneof=pending confirmed declined"`
	CheckedIn  *bool        `json:"checked_in"`
	// ScanTypes matches anyone scanned for at least one of them.
	ScanTypes []string   `json:"scan_types" validate:"omitempty,max=50,dive,min=1,max=100"`
	WalkIn    *bool      `json:"walk_in"`
	Roles     []UserRole `json:"roles" validate:"omitempty,dive,oneof=hacker admin super_admin sponsor"`
	Emails    []string   `json:"emails" validate:"omitempty,max=5000,dive,email,max=254"`
}

// EmailRecipient is one person an audience reaches. UserID is nil for a
// pasted address with no account.
type EmailRecipient struct {
	Email     string  `json:"email"`
	UserID    *string `json:"user_id"`
	FirstName *string `json:"first_name"`
	// AlreadySent is set when an earlier send of the same template reached them.
	AlreadySent bool `json:"already_sent"`
}

// EmailSend is one send in the history, with how far it has got.
type EmailSend struct {
	ID           string          `json:"id"`
	TemplateKey  string          `json:"template_key"`
	TemplateName string          `json:"template_name"`
	Audience     json.RawMessage `json:"audience" swaggertype:"object"`
	SentByEmail  *string         `json:"sent_by_email"`
	Total        int             `json:"total"`
	Sent         int             `json:"sent"`
	Failed       int             `json:"failed"`
	CreatedAt    time.Time       `json:"created_at"`
	// FinishedAt is nil while the send is still going, or if the server
	// stopped before it finished; its pending recipients were never emailed.
	FinishedAt *time.Time `json:"finished_at"`
}

// EmailSendFailure is a recipient a send couldn't reach.
type EmailSendFailure struct {
	Email string `json:"email"`
	Error string `json:"error"`
}

type EmailSendsStore struct {
	db *sql.DB
}

// visibleStatusSQL is the status a hacker sees on their application.
const visibleStatusSQL = `CASE
	WHEN a.released_status IS NOT NULL THEN a.released_status::text
	WHEN a.status = 'draft' THEN 'draft'
	ELSE 'submitted' END`

// Recipients lists everyone audience reaches, ordered by email, marking who an
// earlier send of templateKey already reached.
func (s *EmailSendsStore) Recipients(ctx context.Context, audience EmailAudience, templateKey string) ([]EmailRecipient, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration*2)
	defer cancel()

	args := []any{templateKey}
	param := func(v any) string {
		args = append(args, v)
		return fmt.Sprintf("$%d", len(args))
	}
	alreadySent := `EXISTS (
		SELECT 1 FROM email_send_recipients r
		JOIN email_sends es ON es.id = r.send_id
		WHERE es.template_key = $1 AND es.hackathon_id = @hackathon_id AND r.status = 'sent' AND r.email = %s)`

	var query string
	if audience.Mode == AudienceModeList {
		query = `
			SELECT COALESCE(u.email::text, e.email), u.id, a.responses->>'first_name',
			       ` + fmt.Sprintf(alreadySent, "e.email::citext") + `
			FROM unnest(` + param(normalizeEmails(audience.Emails)) + `::text[]) AS e(email)
			LEFT JOIN users u ON u.email = e.email::citext
			LEFT JOIN applications a ON a.user_id = u.id AND a.hackathon_id = @hackathon_id
			ORDER BY 1`
	} else {
		conds := []string{"TRUE"}
		if len(audience.Roles) > 0 {
			conds = append(conds, "u.role::text = ANY("+param(stringsOf(audience.Roles))+"::text[])")
		}
		if len(audience.Statuses) > 0 {
			conds = append(conds, "a.id IS NOT NULL AND "+visibleStatusSQL+" = ANY("+param(audience.Statuses)+"::text[])")
		}
		if len(audience.RSVP) > 0 {
			conds = append(conds, "a.rsvp_status::text = ANY("+param(stringsOf(audience.RSVP))+"::text[])")
		}
		if len(audience.TravelRSVP) > 0 {
			conds = append(conds, "a.travel_rsvp_status::text = ANY("+param(stringsOf(audience.TravelRSVP))+"::text[])")
		}
		if audience.CheckedIn != nil {
			conds = append(conds, "EXISTS (SELECT 1 FROM scans sc WHERE sc.user_id = u.id AND sc.hackathon_id = @hackathon_id AND sc.scan_type IN ("+checkInScanTypesSQL+")) = "+param(*audience.CheckedIn))
		}
		if len(audience.ScanTypes) > 0 {
			conds = append(conds, "EXISTS (SELECT 1 FROM scans sc WHERE sc.user_id = u.id AND sc.hackathon_id = @hackathon_id AND sc.scan_type = ANY("+param(audience.ScanTypes)+"::text[]))")
		}
		if audience.WalkIn != nil {
			conds = append(conds, "EXISTS (SELECT 1 FROM walk_ins w WHERE w.user_id = u.id AND w.hackathon_id = @hackathon_id) = "+param(*audience.WalkIn))
		}
		query = `
			SELECT u.email, u.id, a.responses->>'first_name', ` + fmt.Sprintf(alreadySent, "u.email") + `
			FROM users u
			LEFT JOIN applications a ON a.user_id = u.id AND a.hackathon_id = @hackathon_id
			WHERE ` + strings.Join(conds, " AND ") + `
			ORDER BY u.email`
	}
	query, args, err := bindHackathon(ctx, s.db, query, args...)
	if err != nil {
		return nil, err
	}

	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	recipients := []EmailRecipient{}
	for rows.Next() {
		var r EmailRecipient
		if err := rows.Scan(&r.Email, &r.UserID, &r.FirstName, &r.AlreadySent); err != nil {
			return nil, err
		}
		recipients = append(recipients, r)
	}
	return recipients, rows.Err()
}

// normalizeEmails trims, lowercases and dedupes pasted addresses.
func normalizeEmails(emails []string) []string {
	seen := make(map[string]bool, len(emails))
	out := make([]string, 0, len(emails))
	for _, e := range emails {
		e = strings.ToLower(strings.TrimSpace(e))
		if e != "" && !seen[e] {
			seen[e] = true
			out = append(out, e)
		}
	}
	return out
}

func stringsOf[T ~string](values []T) []string {
	out := make([]string, len(values))
	for i, v := range values {
		out[i] = string(v)
	}
	return out
}

// Create records a send and its recipients, all pending, filling in send's ID
// and CreatedAt.
func (s *EmailSendsStore) Create(ctx context.Context, send *EmailSend, sentBy string, recipients []EmailRecipient) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration*2)
	defer cancel()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	if err := scoped(tx).QueryRowContext(ctx, `
		INSERT INTO email_sends (hackathon_id, template_key, template_name, audience, sent_by)
		VALUES (@hackathon_id, $1, $2, $3, $4)
		RETURNING id, created_at
	`, send.TemplateKey, send.TemplateName, []byte(send.Audience), sentBy).Scan(&send.ID, &send.CreatedAt); err != nil {
		return err
	}

	emails := make([]string, len(recipients))
	userIDs := make([]*string, len(recipients))
	for i, r := range recipients {
		emails[i], userIDs[i] = r.Email, r.UserID
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO email_send_recipients (send_id, email, user_id)
		SELECT $1::uuid, e, u::uuid FROM unnest($2::text[], $3::text[]) AS t(e, u)
		ON CONFLICT DO NOTHING
	`, send.ID, emails, userIDs); err != nil {
		return err
	}

	send.Total = len(recipients)
	return tx.Commit()
}

// MarkRecipient records the outcome of sending to email; sendErr nil means sent.
func (s *EmailSendsStore) MarkRecipient(ctx context.Context, sendID, email string, sendErr error) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	status, reason := "sent", ""
	if sendErr != nil {
		status, reason = "failed", sendErr.Error()
	}
	_, err := s.db.ExecContext(ctx, `
		UPDATE email_send_recipients
		SET status = $3, error = $4, sent_at = CASE WHEN $3 = 'sent' THEN now() END
		WHERE send_id = $1 AND email = $2
	`, sendID, email, status, reason)
	return err
}

func (s *EmailSendsStore) Finish(ctx context.Context, sendID string) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	_, err := s.db.ExecContext(ctx, `UPDATE email_sends SET finished_at = now() WHERE id = $1`, sendID)
	return err
}

// List returns the most recent sends, newest first.
func (s *EmailSendsStore) List(ctx context.Context, limit int) ([]EmailSend, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	rows, err := scoped(s.db).QueryContext(ctx, `
		SELECT es.id, es.template_key, es.template_name, es.audience, u.email,
		       COUNT(r.email),
		       COUNT(r.email) FILTER (WHERE r.status = 'sent'),
		       COUNT(r.email) FILTER (WHERE r.status = 'failed'),
		       es.created_at, es.finished_at
		FROM email_sends es
		LEFT JOIN users u ON u.id = es.sent_by
		LEFT JOIN email_send_recipients r ON r.send_id = es.id
		WHERE es.hackathon_id = @hackathon_id
		GROUP BY es.id, u.email
		ORDER BY es.created_at DESC
		LIMIT $1
	`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	sends := []EmailSend{}
	for rows.Next() {
		var send EmailSend
		var audience []byte
		if err := rows.Scan(&send.ID, &send.TemplateKey, &send.TemplateName, &audience, &send.SentByEmail,
			&send.Total, &send.Sent, &send.Failed, &send.CreatedAt, &send.FinishedAt); err != nil {
			return nil, err
		}
		send.Audience = audience
		sends = append(sends, send)
	}
	return sends, rows.Err()
}

// ListFailures returns the recipients a send couldn't reach, by email.
func (s *EmailSendsStore) ListFailures(ctx context.Context, sendID string) ([]EmailSendFailure, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	rows, err := scoped(s.db).QueryContext(ctx, `
		SELECT email, error FROM email_send_recipients
		WHERE send_id = $1 AND status = 'failed'
		  AND send_id IN (SELECT id FROM email_sends WHERE hackathon_id = @hackathon_id)
		ORDER BY email
	`, sendID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	failures := []EmailSendFailure{}
	for rows.Next() {
		var f EmailSendFailure
		if err := rows.Scan(&f.Email, &f.Error); err != nil {
			return nil, err
		}
		failures = append(failures, f)
	}
	return failures, rows.Err()
}
