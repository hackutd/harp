-- A team's request to 3D print one STL, from review through the queue, a
-- printer, and pickup. The queue is first submitted, first printed: it orders
-- by created_at, which a re-upload or a retried print keeps.
CREATE TABLE IF NOT EXISTS print_jobs (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    requester_id  UUID REFERENCES users(id) ON DELETE SET NULL,
    status        print_job_status NOT NULL DEFAULT 'pending',
    file_path     TEXT NOT NULL,
    file_name     TEXT NOT NULL DEFAULT '',
    triangles     INT NOT NULL DEFAULT 0,
    -- The model's bounding box, read from the STL and taken to be millimetres.
    size_x_mm     REAL NOT NULL DEFAULT 0,
    size_y_mm     REAL NOT NULL DEFAULT 0,
    size_z_mm     REAL NOT NULL DEFAULT 0,
    copies        INT NOT NULL DEFAULT 1 CHECK (copies BETWEEN 1 AND 4),
    responses     JSONB NOT NULL DEFAULT '{}'::jsonb,
    -- The desk's last word to the team: what to fix, why it was turned down,
    -- or why a print is being retried.
    staff_message TEXT NOT NULL DEFAULT '',
    decided_by    UUID REFERENCES users(id) ON DELETE SET NULL,
    decided_at    TIMESTAMPTZ,
    printer_id    UUID REFERENCES printers(id) ON DELETE SET NULL,
    est_minutes   INT,
    started_at    TIMESTAMPTZ,
    finished_at   TIMESTAMPTZ,
    picked_up_at  TIMESTAMPTZ,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_print_jobs_status
    ON print_jobs (status, created_at);

-- One print at a time per printer, so two desks can't start jobs on the same one.
CREATE UNIQUE INDEX IF NOT EXISTS idx_print_jobs_one_per_printer
    ON print_jobs (printer_id) WHERE status = 'printing';

CREATE TRIGGER trg_print_jobs_updated_at
BEFORE UPDATE ON print_jobs
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
