-- Starter questions are per hackathon.
ALTER TABLE chat_starters
    ADD COLUMN IF NOT EXISTS hackathon_id UUID REFERENCES hackathons(id) ON DELETE CASCADE;

UPDATE chat_starters SET hackathon_id = current_hackathon_id() WHERE hackathon_id IS NULL;

ALTER TABLE chat_starters
    ALTER COLUMN hackathon_id SET DEFAULT current_hackathon_id(),
    ALTER COLUMN hackathon_id SET NOT NULL;
