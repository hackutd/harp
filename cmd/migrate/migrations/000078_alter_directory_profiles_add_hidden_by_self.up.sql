-- Hackers can take their own card out of the directory. Kept apart from
-- hidden_by_admin so turning yourself back on can't undo an organizer's hide.
ALTER TABLE directory_profiles ADD COLUMN IF NOT EXISTS hidden_by_self BOOLEAN NOT NULL DEFAULT false;
