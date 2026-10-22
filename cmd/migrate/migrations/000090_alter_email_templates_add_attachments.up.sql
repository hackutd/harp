-- Files attached to every send of a template: [{"id", "filename"}], each a
-- PDF stored at email-attachments/<id>.pdf.
ALTER TABLE email_templates ADD COLUMN IF NOT EXISTS attachments JSONB NOT NULL DEFAULT '[]';
