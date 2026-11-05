-- A hardware request's lifecycle. "Expired" is not a status: it is an approved
-- request whose pickup_by has passed, worked out at read time.
DO $$ BEGIN
    CREATE TYPE hardware_request_status AS ENUM ('pending', 'approved', 'rejected', 'cancelled', 'checked_out', 'returned');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;
