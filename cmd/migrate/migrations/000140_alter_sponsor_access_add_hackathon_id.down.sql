DROP INDEX IF EXISTS idx_sponsor_access_hackathon_email;
DROP INDEX IF EXISTS idx_sponsor_access_hackathon_domain;

ALTER TABLE sponsor_access DROP COLUMN IF EXISTS hackathon_id;
