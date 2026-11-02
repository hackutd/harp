-- Hidden sponsors stay off the public sponsor wall but still list their challenge
-- as a track (e.g. HackUTD's own prizes).
ALTER TABLE sponsors ADD COLUMN hidden BOOLEAN NOT NULL DEFAULT false;
