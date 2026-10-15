-- No query filters responses with @>, @? or @@, the only operators a
-- jsonb_path_ops index serves (name search is ILIKE on ->>), so it was never
-- read. It was still rewritten on every application autosave, and as the one
-- index on a column autosave touches, it kept those updates from being HOT.
DROP INDEX IF EXISTS idx_applications_responses;
