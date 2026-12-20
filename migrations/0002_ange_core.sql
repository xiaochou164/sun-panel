-- AnGe-style core fields for groups and icons.
-- All columns are NOT NULL with defaults so existing rows and older clients stay valid.
ALTER TABLE item_icon_groups ADD COLUMN group_type TEXT NOT NULL DEFAULT 'website';

ALTER TABLE item_icons ADD COLUMN extra_links TEXT NOT NULL DEFAULT '[]';
ALTER TABLE item_icons ADD COLUMN note TEXT NOT NULL DEFAULT '';
ALTER TABLE item_icons ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_icons_user_group_pinned_sort ON item_icons(user_id, item_icon_group_id, pinned DESC, sort, created_at);
