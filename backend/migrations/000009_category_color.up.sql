-- A category's colour is the name of one preset pair. Keep this list the same as
-- model.CategoryColors and the keys of frontend/src/lib/colors.ts, which maps a name to its hex pair.
ALTER TABLE categories ADD COLUMN color TEXT NOT NULL DEFAULT 'stone'
    CONSTRAINT categories_color_check
    CHECK (color IN ('red', 'orange', 'yellow', 'lime', 'green', 'teal', 'cyan', 'blue', 'indigo', 'purple', 'pink', 'stone'));
-- the default only fills existing rows; new rows always get a colour from Go
ALTER TABLE categories ALTER COLUMN color DROP DEFAULT;
