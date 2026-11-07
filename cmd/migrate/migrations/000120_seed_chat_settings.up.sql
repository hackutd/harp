-- Questions each user may ask the hacker chat assistant per hour; 0 turns it off.
INSERT INTO settings (key, value) VALUES ('chat_requests_per_hour', '2'::jsonb)
ON CONFLICT (key) DO NOTHING;
