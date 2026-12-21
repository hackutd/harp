-- Referral credit moves from the account to the application, so each hackathon
-- counts the applicants its own links brought in, returning hackers included.
-- users.referral_id stays until a second hackathon can be created, so the
-- previous release keeps working while this is applied.
ALTER TABLE applications
    ADD COLUMN IF NOT EXISTS referral_id UUID REFERENCES referrals(id) ON DELETE SET NULL;

UPDATE applications a SET referral_id = u.referral_id
FROM users u
WHERE u.id = a.user_id AND u.referral_id IS NOT NULL AND a.referral_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_applications_referral ON applications (referral_id) WHERE referral_id IS NOT NULL;
