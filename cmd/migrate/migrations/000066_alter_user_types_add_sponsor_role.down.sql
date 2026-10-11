-- Postgres cannot drop an enum value, so rebuild the type without it.
UPDATE users SET role = 'hacker' WHERE role = 'sponsor';
UPDATE scheduled_notifications SET target_role = NULL WHERE target_role = 'sponsor';

ALTER TYPE user_role RENAME TO user_role_old;
CREATE TYPE user_role AS ENUM ('hacker', 'admin', 'super_admin');

ALTER TABLE users ALTER COLUMN role DROP DEFAULT;
ALTER TABLE users ALTER COLUMN role TYPE user_role USING role::text::user_role;
ALTER TABLE users ALTER COLUMN role SET DEFAULT 'hacker';

ALTER TABLE scheduled_notifications
    ALTER COLUMN target_role TYPE user_role USING target_role::text::user_role;

DROP TYPE user_role_old;
