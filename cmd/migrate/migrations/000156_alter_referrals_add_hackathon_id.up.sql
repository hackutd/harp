-- Referral links belong to a hackathon. The old code index stays alongside it
-- until a second hackathon can be created, so the previous release keeps
-- working while this is applied.
ALTER TABLE referrals
    ADD COLUMN IF NOT EXISTS hackathon_id UUID REFERENCES hackathons(id) ON DELETE CASCADE;

UPDATE referrals SET hackathon_id = current_hackathon_id() WHERE hackathon_id IS NULL;

ALTER TABLE referrals
    ALTER COLUMN hackathon_id SET DEFAULT current_hackathon_id(),
    ALTER COLUMN hackathon_id SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_referrals_hackathon_code ON referrals (hackathon_id, code);
