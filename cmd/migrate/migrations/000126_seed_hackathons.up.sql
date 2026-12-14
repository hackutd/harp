-- The hackathon this database has been running all along becomes the first,
-- current one.
INSERT INTO hackathons (is_current)
SELECT true
WHERE NOT EXISTS (SELECT 1 FROM hackathons);
