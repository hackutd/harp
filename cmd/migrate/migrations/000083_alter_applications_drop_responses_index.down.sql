CREATE INDEX IF NOT EXISTS idx_applications_responses ON applications USING gin (responses jsonb_path_ops);
