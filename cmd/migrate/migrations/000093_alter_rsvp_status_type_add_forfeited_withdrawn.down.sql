-- Postgres cannot drop an enum value, so rebuild the type without them.
-- A forfeited spot goes back to pending and a withdrawn one to declined.
UPDATE applications SET rsvp_status = 'pending' WHERE rsvp_status = 'forfeited';
UPDATE applications SET rsvp_status = 'declined' WHERE rsvp_status = 'withdrawn';
UPDATE applications SET travel_rsvp_status = 'pending' WHERE travel_rsvp_status IN ('forfeited', 'withdrawn');

ALTER TYPE rsvp_status RENAME TO rsvp_status_old;
CREATE TYPE rsvp_status AS ENUM ('pending', 'confirmed', 'declined');

ALTER TABLE applications ALTER COLUMN rsvp_status DROP DEFAULT;
ALTER TABLE applications ALTER COLUMN rsvp_status TYPE rsvp_status USING rsvp_status::text::rsvp_status;
ALTER TABLE applications ALTER COLUMN rsvp_status SET DEFAULT 'pending';

ALTER TABLE applications ALTER COLUMN travel_rsvp_status DROP DEFAULT;
ALTER TABLE applications ALTER COLUMN travel_rsvp_status TYPE rsvp_status USING travel_rsvp_status::text::rsvp_status;
ALTER TABLE applications ALTER COLUMN travel_rsvp_status SET DEFAULT 'pending';

DROP TYPE rsvp_status_old;
