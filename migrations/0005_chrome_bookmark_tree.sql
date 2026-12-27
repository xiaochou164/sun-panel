-- Durable Chrome bookmark tree snapshots and incremental sync metadata.
CREATE TABLE IF NOT EXISTS chrome_bookmark_nodes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL DEFAULT 'default',
  node_id TEXT NOT NULL,
  parent_node_id TEXT,
  node_type TEXT NOT NULL DEFAULT 'bookmark',
  title TEXT NOT NULL DEFAULT '',
  url TEXT,
  node_index INTEGER NOT NULL DEFAULT 0,
  date_added INTEGER,
  date_last_used INTEGER,
  payload_json TEXT NOT NULL DEFAULT '{}',
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT,
  UNIQUE(user_id, device_id, node_id)
);
CREATE INDEX IF NOT EXISTS idx_chrome_bookmark_nodes_parent
  ON chrome_bookmark_nodes(user_id, device_id, parent_node_id, node_index);
CREATE INDEX IF NOT EXISTS idx_chrome_bookmark_nodes_revision
  ON chrome_bookmark_nodes(user_id, device_id, revision);

CREATE TABLE IF NOT EXISTS chrome_bookmark_sync (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0,
  client_revision INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY(user_id, device_id)
);
