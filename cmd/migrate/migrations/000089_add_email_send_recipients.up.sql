-- Who one send reached. A row starts pending and becomes sent once the mail
-- provider accepts the message, or failed with the reason.
CREATE TABLE IF NOT EXISTS email_send_recipients (
    send_id UUID NOT NULL REFERENCES email_sends(id) ON DELETE CASCADE,
    email   CITEXT NOT NULL,
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    status  TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
    error   TEXT NOT NULL DEFAULT '',
    sent_at TIMESTAMPTZ,
    PRIMARY KEY (send_id, email)
);

-- "Skip people already sent this" looks recipients up by address.
CREATE INDEX idx_email_send_recipients_email ON email_send_recipients(email) WHERE status = 'sent';
