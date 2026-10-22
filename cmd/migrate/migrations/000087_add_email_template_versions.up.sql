-- Every save of an email template, newest last, so an edit can be undone.
CREATE TABLE IF NOT EXISTS email_template_versions (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    template_key TEXT NOT NULL REFERENCES email_templates(key) ON DELETE CASCADE,
    subject      TEXT NOT NULL,
    html         TEXT NOT NULL,
    from_name    TEXT NOT NULL DEFAULT '',
    reply_to     TEXT NOT NULL DEFAULT '',
    attach_qr    BOOLEAN NOT NULL DEFAULT false,
    created_by   UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_email_template_versions_key_created
    ON email_template_versions(template_key, created_at DESC);
