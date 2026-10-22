-- The five tags the portal used to hard-code, with the colors they had.
INSERT INTO schedule_tags (name, color, display_order) VALUES
    ('Required', 'red', 0),
    ('Company Events', 'orange', 1),
    ('Food', 'green', 2),
    ('Workshops', 'blue', 3),
    ('For Fun', 'purple', 4)
ON CONFLICT DO NOTHING;
