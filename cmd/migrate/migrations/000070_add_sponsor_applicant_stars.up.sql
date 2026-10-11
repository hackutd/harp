-- Applicants a sponsor has starred, shared by everyone signed in for that
-- sponsor. The primary key serves the per-sponsor lookup in the applicant list.
CREATE TABLE IF NOT EXISTS sponsor_applicant_stars (
    sponsor_id UUID NOT NULL REFERENCES sponsors(id) ON DELETE CASCADE,
    application_id UUID NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    starred_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    PRIMARY KEY (sponsor_id, application_id)
);
