-- Accounts barred from the hacker chat assistant after a prompt-injection
-- attempt, one row per user. A row whose blocked_until has passed is inert and
-- is overwritten by the next block.
CREATE TABLE IF NOT EXISTS chat_blocks (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    phrase TEXT NOT NULL,
    message TEXT NOT NULL,
    blocked_until TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
