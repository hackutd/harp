DROP INDEX IF EXISTS idx_user_notifications_hackathon_user;

ALTER TABLE user_notifications DROP COLUMN IF EXISTS hackathon_id;
