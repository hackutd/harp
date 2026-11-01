-- Everyone on the team behind a print job, the requester included. Each of
-- them sees the job and hears about it.
CREATE TABLE IF NOT EXISTS print_job_members (
    job_id  UUID NOT NULL REFERENCES print_jobs(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (job_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_print_job_members_user
    ON print_job_members (user_id);
