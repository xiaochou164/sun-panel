-- First-phase bookmark storage. Legacy webpage icons remain untouched and are exposed
-- through bookmark_legacy_webpage_items below for read-only consumers/migration jobs.
CREATE TABLE IF NOT EXISTS bookmark_folders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_bookmark_folders_user_sort
  ON bookmark_folders(user_id, deleted_at, sort, created_at);

CREATE TABLE IF NOT EXISTS bookmarks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  folder_id INTEGER REFERENCES bookmark_folders(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  favicon TEXT NOT NULL DEFAULT '',
  icon_json TEXT NOT NULL DEFAULT '{}',
  sort INTEGER NOT NULL DEFAULT 0,
  is_favorite INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_bookmarks_user_folder_sort
  ON bookmarks(user_id, folder_id, deleted_at, sort, created_at);
CREATE INDEX IF NOT EXISTS idx_bookmarks_user_updated
  ON bookmarks(user_id, updated_at);

CREATE TABLE IF NOT EXISTS bookmark_tags (
  bookmark_id INTEGER NOT NULL REFERENCES bookmarks(id) ON DELETE CASCADE,
  tag TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (bookmark_id, tag)
);
CREATE INDEX IF NOT EXISTS idx_bookmark_tags_tag ON bookmark_tags(tag);

-- Compatibility projection for existing item_icon_groups/item_icons rows. It is
-- deliberately read-only: new bookmark writes never mutate legacy tables.
CREATE VIEW IF NOT EXISTS bookmark_legacy_webpage_items AS
SELECT i.id AS legacy_item_id,
       i.user_id,
       i.item_icon_group_id AS legacy_folder_id,
       g.title AS folder_title,
       i.title,
       i.url,
       i.description,
       i.created_at,
       i.updated_at,
       i.deleted_at
FROM item_icons i
JOIN item_icon_groups g ON g.id = i.item_icon_group_id
WHERE g.group_type = 'webpage';
