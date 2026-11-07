-- Some hardware (robots, VR, smart glasses) is lent only against every
-- teammate's driver's license. The flag marks those items; the member
-- columns record each teammate's license the desk holds, alongside the
-- single license on hardware_requests that everything else uses.
ALTER TABLE hardware_items
    ADD COLUMN IF NOT EXISTS requires_team_licenses BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE hardware_request_members
    ADD COLUMN IF NOT EXISTS license_collected_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS license_slot         TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS license_returned_at  TIMESTAMPTZ;
