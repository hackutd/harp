-- Today's admins and sponsors keep their role in the current hackathon.
INSERT INTO hackathon_roles (hackathon_id, user_id, role)
SELECT current_hackathon_id(), id, role
FROM users
WHERE role IN ('admin', 'sponsor')
ON CONFLICT DO NOTHING;
