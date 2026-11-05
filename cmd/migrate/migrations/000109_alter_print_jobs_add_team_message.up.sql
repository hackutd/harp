-- The team's last word to the desk: a typed answer to a print sent back for
-- changes, instead of a new file. A re-upload clears it.
ALTER TABLE print_jobs ADD COLUMN team_message TEXT NOT NULL DEFAULT '';
