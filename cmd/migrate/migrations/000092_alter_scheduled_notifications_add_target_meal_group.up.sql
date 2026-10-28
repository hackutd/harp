-- Lets a notification go to one meal group instead of a whole role. Group names
-- live in the meal_groups setting (JSONB), so this is plain text, not a foreign key;
-- the settings handler refuses to remove a name a pending notification still uses.
ALTER TABLE scheduled_notifications ADD COLUMN target_meal_group TEXT;
