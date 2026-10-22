-- One send of an email template to an audience from the Emails page. The
-- template is copied by key and name, not referenced, so deleting a custom
-- email keeps its history.
CREATE TABLE IF NOT EXISTS email_sends (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    template_key  TEXT NOT NULL,
    template_name TEXT NOT NULL,
    audience      JSONB NOT NULL,
    sent_by       UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at   TIMESTAMPTZ
);

CREATE INDEX idx_email_sends_template_key ON email_sends(template_key);
CREATE INDEX idx_email_sends_created_at ON email_sends(created_at DESC);
