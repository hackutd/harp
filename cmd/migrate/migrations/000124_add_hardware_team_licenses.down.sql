ALTER TABLE hardware_request_members
    DROP COLUMN IF EXISTS license_returned_at,
    DROP COLUMN IF EXISTS license_slot,
    DROP COLUMN IF EXISTS license_collected_at;

ALTER TABLE hardware_items
    DROP COLUMN IF EXISTS requires_team_licenses;
