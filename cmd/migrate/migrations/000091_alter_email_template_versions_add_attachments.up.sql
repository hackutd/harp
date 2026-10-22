-- A version keeps its attachments so restoring it restores them too.
ALTER TABLE email_template_versions ADD COLUMN IF NOT EXISTS attachments JSONB NOT NULL DEFAULT '[]';
