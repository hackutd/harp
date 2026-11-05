-- The team a print was sent for: its name on the desk's cards and the
-- per-team cap. print_job_members still records who was on it then.
ALTER TABLE print_jobs
    ADD COLUMN IF NOT EXISTS team_id UUID REFERENCES teams(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_print_jobs_team
    ON print_jobs (team_id);
