-- Hackers who shared their profile at a sponsor's booth. Sharing counts as
-- consent for that sponsor alone, on top of the application's consent tick.
CREATE TABLE IF NOT EXISTS sponsor_booth_shares (
    sponsor_id UUID NOT NULL REFERENCES sponsors(id) ON DELETE CASCADE,
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (sponsor_id, user_id)
);
