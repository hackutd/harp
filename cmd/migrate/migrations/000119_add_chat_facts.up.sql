-- Facts the hacker chat assistant answers from, written by super admins.
CREATE TABLE IF NOT EXISTS chat_facts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    text TEXT NOT NULL,
    display_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_chat_facts_updated_at
BEFORE UPDATE ON chat_facts
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
