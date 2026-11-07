-- Sponsor codes stay closed until a super admin opens them when hacking starts.
INSERT INTO settings (key, value) VALUES ('codes_enabled', 'false'::jsonb)
ON CONFLICT (key) DO NOTHING;
