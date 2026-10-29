-- forfeited: a super admin gave up a spot whose hacker never RSVP'd.
-- withdrawn: the hacker gave up a spot they had confirmed.
-- Both keep the application and its answers; a super admin's RSVP reset reopens them.
ALTER TYPE rsvp_status ADD VALUE IF NOT EXISTS 'forfeited';
ALTER TYPE rsvp_status ADD VALUE IF NOT EXISTS 'withdrawn';
