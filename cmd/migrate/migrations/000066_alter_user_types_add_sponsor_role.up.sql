-- Sponsors sit outside the hacker < admin < super_admin hierarchy: they only
-- reach /v1/sponsor/*, and only while their sponsor_access entry is active.
ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'sponsor';
