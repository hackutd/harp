-- Printers are per hackathon; a new hackathon gets its own copy.
ALTER TABLE printers
    ADD COLUMN IF NOT EXISTS hackathon_id UUID REFERENCES hackathons(id) ON DELETE CASCADE;

UPDATE printers SET hackathon_id = current_hackathon_id() WHERE hackathon_id IS NULL;

ALTER TABLE printers
    ALTER COLUMN hackathon_id SET DEFAULT current_hackathon_id(),
    ALTER COLUMN hackathon_id SET NOT NULL;
