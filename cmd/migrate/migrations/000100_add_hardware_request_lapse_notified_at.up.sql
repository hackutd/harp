-- When the team was told their pickup window lapsed; NULL until the sweep
-- notices, and reset by a fresh approval.
ALTER TABLE hardware_requests ADD COLUMN IF NOT EXISTS lapse_notified_at TIMESTAMPTZ;
