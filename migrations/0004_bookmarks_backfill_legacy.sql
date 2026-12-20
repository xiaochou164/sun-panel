-- Backfill legacy webpage items into the canonical bookmark domain.
-- INSERT OR IGNORE keeps this safe for databases that already ran the migration
-- or were partially imported.
INSERT OR IGNORE INTO bookmark_folders (id, user_id, name, description, sort, created_at, updated_at, deleted_at)
SELECT id, user_id, title, description, sort, created_at, updated_at, deleted_at
FROM item_icon_groups
WHERE group_type = 'webpage';

INSERT OR IGNORE INTO bookmarks (
  id, user_id, folder_id, title, url, description, note, favicon, icon_json,
  sort, is_favorite, created_at, updated_at, deleted_at
)
SELECT
  i.id,
  i.user_id,
  i.item_icon_group_id,
  i.title,
  i.url,
  i.description,
  i.note,
  '',
  i.icon_json,
  i.sort,
  COALESCE(i.pinned, 0),
  i.created_at,
  i.updated_at,
  i.deleted_at
FROM item_icons i
JOIN item_icon_groups g ON g.id = i.item_icon_group_id
WHERE g.group_type = 'webpage';
