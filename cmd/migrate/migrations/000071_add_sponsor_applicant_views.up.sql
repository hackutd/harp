-- Applicants a sponsor has marked as viewed, shared by everyone signed in for
-- that sponsor so a recruiting team can split the list between them. The
-- primary key serves the per-sponsor lookup in the applicant list.
CREATE TABLE IF NOT EXISTS sponsor_applicant_views (
    sponsor_id UUID NOT NULL REFERENCES sponsors(id) ON DELETE CASCADE,
    application_id UUID NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    viewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    PRIMARY KEY (sponsor_id, application_id)
);
