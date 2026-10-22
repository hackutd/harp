-- Email templates edited on the super admin Emails page. A row under a
-- built-in key (decision_accepted, magic_link, ...) replaces the email bundled
-- in the binary; any other key is a custom campaign. html and subject are Go
-- templates rendered per recipient.
CREATE TABLE IF NOT EXISTS email_templates (
    key        TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    name       TEXT NOT NULL,
    subject    TEXT NOT NULL,
    html       TEXT NOT NULL,
    from_name  TEXT NOT NULL DEFAULT '',
    reply_to   TEXT NOT NULL DEFAULT '',
    attach_qr  BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_email_templates_updated_at
BEFORE UPDATE ON email_templates
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
