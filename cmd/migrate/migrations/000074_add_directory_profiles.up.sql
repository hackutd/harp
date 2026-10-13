-- A hacker's card in the attendee directory. Membership comes from the RSVP
-- (or a promoted walk-in), not from this row: a confirmed hacker is listed
-- with their first name and photo before they ever save a profile.
-- skills, interests and contacts are JSONB arrays so free text with commas
-- survives intact.
CREATE TABLE IF NOT EXISTS directory_profiles (
    user_id            UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    display_name       TEXT,
    pronouns           TEXT,
    icebreaker_question TEXT,
    icebreaker_answer  TEXT,
    skills             JSONB NOT NULL DEFAULT '[]' CHECK (jsonb_array_length(skills) <= 3),
    interests          JSONB NOT NULL DEFAULT '[]' CHECK (jsonb_array_length(interests) <= 5),
    pace               directory_pace,
    -- Only used when the RSVP has no Discord username (promoted walk-ins).
    discord_username   TEXT,
    contacts           JSONB NOT NULL DEFAULT '[]' CHECK (jsonb_array_length(contacts) <= 6),
    hidden_by_admin    BOOLEAN NOT NULL DEFAULT false,
    -- When the hacker saw the directory welcome; NULL shows it on next visit.
    welcomed_at        TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_directory_profiles_updated_at
    BEFORE UPDATE ON directory_profiles FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();
