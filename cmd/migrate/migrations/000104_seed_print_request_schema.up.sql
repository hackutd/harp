-- 3D print request form schema: the questions a team answers when sending a
-- print. The STL, copies and team emails are fixed parts of the form, not
-- fields here. Super admins can modify this at runtime.
INSERT INTO settings (key, value) VALUES ('print_request_schema', '[
    {"id": "print_purpose", "type": "textarea", "label": "What is it for?",                                        "required": true,  "section": "print", "section_label": "Your print", "section_order": 1, "display_order": 1, "validation": {"maxLength": 500}},
    {"id": "print_notes",   "type": "textarea", "label": "Anything we should know (which side faces down, supports)?", "required": false, "section": "print", "section_label": "Your print", "section_order": 1, "display_order": 2, "validation": {"maxLength": 500}},
    {"id": "ack_best_effort", "type": "checkbox", "label": "We understand prints are best-effort and may fail or be delayed", "required": true, "section": "print", "section_label": "Your print", "section_order": 1, "display_order": 3}
]'::jsonb)
ON CONFLICT (key) DO NOTHING;
