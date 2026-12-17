-- Each hackathon has its own FAQ.
ALTER TABLE faqs
    ADD COLUMN IF NOT EXISTS hackathon_id UUID REFERENCES hackathons(id) ON DELETE CASCADE;

UPDATE faqs SET hackathon_id = current_hackathon_id() WHERE hackathon_id IS NULL;

ALTER TABLE faqs
    ALTER COLUMN hackathon_id SET DEFAULT current_hackathon_id(),
    ALTER COLUMN hackathon_id SET NOT NULL;
