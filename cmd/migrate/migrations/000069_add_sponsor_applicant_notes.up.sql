-- A sponsor recruiter's note on one applicant, like a reviewer's note when
-- grading. Everyone signed in for the same sponsor reads them; each author has
-- one note per applicant. The unique index also serves the per-applicant read.
CREATE TABLE IF NOT EXISTS sponsor_applicant_notes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sponsor_id UUID NOT NULL REFERENCES sponsors(id) ON DELETE CASCADE,
    application_id UUID NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    author_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    notes TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    UNIQUE (sponsor_id, application_id, author_id)
);

CREATE TRIGGER trg_sponsor_applicant_notes_updated_at
BEFORE UPDATE ON sponsor_applicant_notes
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
