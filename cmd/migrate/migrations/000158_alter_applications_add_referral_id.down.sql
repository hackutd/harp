DROP INDEX IF EXISTS idx_applications_referral;

ALTER TABLE applications DROP COLUMN IF EXISTS referral_id;
