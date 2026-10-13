DO $$ BEGIN
    CREATE TYPE directory_connection_status AS ENUM ('pending', 'accepted', 'declined');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;
