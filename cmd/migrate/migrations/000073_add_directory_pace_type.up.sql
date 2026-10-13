DO $$ BEGIN
    CREATE TYPE directory_pace AS ENUM ('vibing', 'steady', 'locked_in', 'no_sleep');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;
