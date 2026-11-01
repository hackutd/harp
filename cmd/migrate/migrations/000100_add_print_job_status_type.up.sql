-- A 3D print job's lifecycle. A failed print goes back to queued (retry) or to
-- changes_requested (the file is the problem); there is no failed status.
DO $$ BEGIN
    CREATE TYPE print_job_status AS ENUM ('pending', 'changes_requested', 'rejected', 'cancelled', 'queued', 'printing', 'ready', 'picked_up');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;
