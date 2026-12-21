-- The assistant's facts are per hackathon, like the hackerpack they add to.
ALTER TABLE chat_facts
    ADD COLUMN IF NOT EXISTS hackathon_id UUID REFERENCES hackathons(id) ON DELETE CASCADE;

UPDATE chat_facts SET hackathon_id = current_hackathon_id() WHERE hackathon_id IS NULL;

ALTER TABLE chat_facts
    ALTER COLUMN hackathon_id SET DEFAULT current_hackathon_id(),
    ALTER COLUMN hackathon_id SET NOT NULL;
