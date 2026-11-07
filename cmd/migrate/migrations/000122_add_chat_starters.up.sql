-- Starter questions shown when the hacker chat opens, each with a fixed
-- answer written by super admins, so clicking one never calls the model.
CREATE TABLE IF NOT EXISTS chat_starters (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    question TEXT NOT NULL,
    answer TEXT NOT NULL,
    display_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_chat_starters_updated_at
BEFORE UPDATE ON chat_starters
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
