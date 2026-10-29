-- Hardware request form schema: the questions a team answers when asking to
-- borrow hardware. The item list and team emails are fixed parts of the form,
-- not fields here. Super admins can modify this at runtime.
INSERT INTO settings (key, value) VALUES ('hardware_request_schema', '[
    {"id": "project_idea",        "type": "textarea", "label": "What are you building?",                             "required": true, "section": "hardware", "section_label": "Your project", "section_order": 1, "display_order": 1, "validation": {"maxLength": 1000}},
    {"id": "hardware_use",        "type": "textarea", "label": "How will you use this hardware in it?",              "required": true, "section": "hardware", "section_label": "Your project", "section_order": 1, "display_order": 2, "validation": {"maxLength": 1000}},
    {"id": "hardware_experience", "type": "select",   "label": "How much hardware experience does your team have?", "required": true, "section": "hardware", "section_label": "Your project", "section_order": 1, "display_order": 3, "options": ["First time", "Some experience", "Comfortable"]},
    {"id": "ack_return",          "type": "checkbox", "label": "We''ll return all non-consumable hardware before judging", "required": true, "section": "hardware", "section_label": "Your project", "section_order": 1, "display_order": 4},
    {"id": "ack_license",         "type": "checkbox", "label": "One of us will leave a driver''s license at the hardware desk when we pick up", "required": true, "section": "hardware", "section_label": "Your project", "section_order": 1, "display_order": 5}
]'::jsonb)
ON CONFLICT (key) DO NOTHING;
