-- No consent field until a super admin picks one, so sponsors see nobody.
INSERT INTO settings (key, value) VALUES (
    'sponsor_portal',
    '{"consent_field": "", "visible_fields": ["university", "major", "level_of_study", "github", "linkedin", "website", "hackathons_attended", "experience_level"]}'::jsonb
)
ON CONFLICT (key) DO NOTHING;
