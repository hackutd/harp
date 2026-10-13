-- A one-line role shown on organizer and sponsor cards ("Logistics lead",
-- "Recruiter, SWE"). Hackers don't set it.
ALTER TABLE directory_profiles ADD COLUMN IF NOT EXISTS title TEXT;
