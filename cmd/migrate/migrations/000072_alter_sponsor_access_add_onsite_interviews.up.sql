-- Grants on-site interviews to an access entry whose sponsor's tier would not
-- (Title and Platinum always have them).
ALTER TABLE sponsor_access ADD COLUMN IF NOT EXISTS onsite_interviews BOOLEAN NOT NULL DEFAULT FALSE;
