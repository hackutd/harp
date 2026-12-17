-- A user's notification feed is per hackathon: last year's team invites and
-- hardware pickups don't follow them into the next one.
ALTER TABLE user_notifications
    ADD COLUMN IF NOT EXISTS hackathon_id UUID REFERENCES hackathons(id) ON DELETE CASCADE;

UPDATE user_notifications SET hackathon_id = current_hackathon_id() WHERE hackathon_id IS NULL;

ALTER TABLE user_notifications
    ALTER COLUMN hackathon_id SET DEFAULT current_hackathon_id(),
    ALTER COLUMN hackathon_id SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_user_notifications_hackathon_user ON user_notifications (hackathon_id, user_id, created_at DESC);
