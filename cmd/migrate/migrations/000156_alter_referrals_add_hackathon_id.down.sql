DROP INDEX IF EXISTS idx_referrals_hackathon_code;

ALTER TABLE referrals DROP COLUMN IF EXISTS hackathon_id;
