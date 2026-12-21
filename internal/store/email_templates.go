package store

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"encoding/json"
	"errors"
	"fmt"
	"time"
)

// EmailTemplate is an email edited on the super admin Emails page. A built-in
// email's key is fixed (decision_accepted, magic_link, ...); a custom
// campaign's key is generated.
type EmailTemplate struct {
	Key      string `json:"key"`
	Name     string `json:"name"`
	Subject  string `json:"subject"`
	HTML     string `json:"html"`
	FromName string `json:"from_name"`
	ReplyTo  string `json:"reply_to"`
	AttachQR bool   `json:"attach_qr"`
	// Attachments is never null in JSON.
	Attachments EmailAttachments `json:"attachments"`
	CreatedAt   time.Time        `json:"created_at"`
	UpdatedAt   time.Time        `json:"updated_at"`
}

// EmailAttachment is a PDF attached to every send of a template, stored at
// email-attachments/<ID>.pdf.
type EmailAttachment struct {
	ID       string `json:"id" validate:"required,hexadecimal,len=32"`
	Filename string `json:"filename" validate:"required,max=200"`
}

// EmailAttachments is stored as a JSONB array.
type EmailAttachments []EmailAttachment

func (a EmailAttachments) Value() (driver.Value, error) {
	if a == nil {
		return []byte("[]"), nil
	}
	return json.Marshal(a)
}

func (a *EmailAttachments) Scan(src any) error {
	b, ok := src.([]byte)
	if !ok {
		s, isString := src.(string)
		if !isString {
			return fmt.Errorf("email attachments: unexpected type %T", src)
		}
		b = []byte(s)
	}
	return json.Unmarshal(b, a)
}

// EmailTemplateVersion is one saved state of a template.
type EmailTemplateVersion struct {
	ID             string           `json:"id"`
	Subject        string           `json:"subject"`
	HTML           string           `json:"html"`
	FromName       string           `json:"from_name"`
	ReplyTo        string           `json:"reply_to"`
	AttachQR       bool             `json:"attach_qr"`
	Attachments    EmailAttachments `json:"attachments"`
	CreatedByEmail *string          `json:"created_by_email"`
	CreatedAt      time.Time        `json:"created_at"`
}

type EmailTemplatesStore struct {
	db *sql.DB
}

const emailTemplateColumns = `key, name, subject, html, from_name, reply_to, attach_qr, attachments, created_at, updated_at`

func scanEmailTemplate(row interface{ Scan(...any) error }, t *EmailTemplate) error {
	return row.Scan(&t.Key, &t.Name, &t.Subject, &t.HTML, &t.FromName, &t.ReplyTo, &t.AttachQR, &t.Attachments, &t.CreatedAt, &t.UpdatedAt)
}

func (s *EmailTemplatesStore) List(ctx context.Context) ([]EmailTemplate, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	rows, err := scoped(s.db).QueryContext(ctx, `
		SELECT `+emailTemplateColumns+` FROM email_templates WHERE hackathon_id = @hackathon_id ORDER BY created_at`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	templates := []EmailTemplate{}
	for rows.Next() {
		var t EmailTemplate
		if err := scanEmailTemplate(rows, &t); err != nil {
			return nil, err
		}
		templates = append(templates, t)
	}
	return templates, rows.Err()
}

func (s *EmailTemplatesStore) Get(ctx context.Context, key string) (*EmailTemplate, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	var t EmailTemplate
	err := scanEmailTemplate(scoped(s.db).QueryRowContext(ctx, `
		SELECT `+emailTemplateColumns+` FROM email_templates WHERE key = $1 AND hackathon_id = @hackathon_id`, key), &t)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &t, nil
}

// Save writes t and records it as a new version. An empty key creates a
// template under a generated key; otherwise the row is inserted or replaced
// only when upsert is set, and must already exist when it isn't.
func (s *EmailTemplatesStore) Save(ctx context.Context, t *EmailTemplate, upsert bool, savedBy string) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var row *sql.Row
	switch {
	case t.Key == "":
		row = scoped(tx).QueryRowContext(ctx, `
			INSERT INTO email_templates (hackathon_id, name, subject, html, from_name, reply_to, attach_qr, attachments)
			VALUES (@hackathon_id, $1, $2, $3, $4, $5, $6, $7)
			RETURNING `+emailTemplateColumns,
			t.Name, t.Subject, t.HTML, t.FromName, t.ReplyTo, t.AttachQR, t.Attachments)
	case upsert:
		row = scoped(tx).QueryRowContext(ctx, `
			INSERT INTO email_templates (hackathon_id, key, name, subject, html, from_name, reply_to, attach_qr, attachments)
			VALUES (@hackathon_id, $1, $2, $3, $4, $5, $6, $7, $8)
			ON CONFLICT (hackathon_id, key) DO UPDATE SET
				name = EXCLUDED.name, subject = EXCLUDED.subject, html = EXCLUDED.html,
				from_name = EXCLUDED.from_name, reply_to = EXCLUDED.reply_to, attach_qr = EXCLUDED.attach_qr,
				attachments = EXCLUDED.attachments
			RETURNING `+emailTemplateColumns,
			t.Key, t.Name, t.Subject, t.HTML, t.FromName, t.ReplyTo, t.AttachQR, t.Attachments)
	default:
		row = scoped(tx).QueryRowContext(ctx, `
			UPDATE email_templates
			SET name = $2, subject = $3, html = $4, from_name = $5, reply_to = $6, attach_qr = $7, attachments = $8
			WHERE key = $1 AND hackathon_id = @hackathon_id
			RETURNING `+emailTemplateColumns,
			t.Key, t.Name, t.Subject, t.HTML, t.FromName, t.ReplyTo, t.AttachQR, t.Attachments)
	}
	if err := scanEmailTemplate(row, t); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		}
		return err
	}

	if _, err := scoped(tx).ExecContext(ctx, `
		INSERT INTO email_template_versions (hackathon_id, template_key, subject, html, from_name, reply_to, attach_qr, attachments, created_by)
		VALUES (@hackathon_id, $1, $2, $3, $4, $5, $6, $7, $8)
	`, t.Key, t.Subject, t.HTML, t.FromName, t.ReplyTo, t.AttachQR, t.Attachments, savedBy); err != nil {
		return err
	}

	return tx.Commit()
}

func (s *EmailTemplatesStore) Delete(ctx context.Context, key string) error {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	result, err := scoped(s.db).ExecContext(ctx, `DELETE FROM email_templates WHERE key = $1 AND hackathon_id = @hackathon_id`, key)
	if err != nil {
		return err
	}
	rows, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if rows == 0 {
		return ErrNotFound
	}
	return nil
}

// ListVersions returns a template's most recent saves, newest first.
func (s *EmailTemplatesStore) ListVersions(ctx context.Context, key string, limit int) ([]EmailTemplateVersion, error) {
	ctx, cancel := context.WithTimeout(ctx, QueryTimeoutDuration)
	defer cancel()

	rows, err := scoped(s.db).QueryContext(ctx, `
		SELECT v.id, v.subject, v.html, v.from_name, v.reply_to, v.attach_qr, v.attachments, u.email, v.created_at
		FROM email_template_versions v
		LEFT JOIN users u ON u.id = v.created_by
		WHERE v.template_key = $1 AND v.hackathon_id = @hackathon_id
		ORDER BY v.created_at DESC
		LIMIT $2
	`, key, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	versions := []EmailTemplateVersion{}
	for rows.Next() {
		var v EmailTemplateVersion
		if err := rows.Scan(&v.ID, &v.Subject, &v.HTML, &v.FromName, &v.ReplyTo, &v.AttachQR, &v.Attachments, &v.CreatedByEmail, &v.CreatedAt); err != nil {
			return nil, err
		}
		versions = append(versions, v)
	}
	return versions, rows.Err()
}
