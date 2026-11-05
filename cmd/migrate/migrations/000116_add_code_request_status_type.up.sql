-- A code request's lifecycle: waiting on an organizer, then approved (a code
-- was given) or rejected.
DO $$ BEGIN
    CREATE TYPE code_request_status AS ENUM ('pending', 'approved', 'rejected');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;
