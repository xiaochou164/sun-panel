#!/usr/bin/env python3
import argparse, hashlib, pathlib, sqlite3

parser = argparse.ArgumentParser(); parser.add_argument('--out', required=True); args = parser.parse_args()
root = pathlib.Path(args.out); (root / 'uploads/2026/09/21').mkdir(parents=True, exist_ok=True)
(root / 'uploads/2026/09/21/icon.png').write_bytes(b'legacy-fixture')
db = sqlite3.connect(root / 'database.db')
db.executescript('''
CREATE TABLE user (id INTEGER PRIMARY KEY, created_at TEXT, updated_at TEXT, username TEXT, password TEXT, name TEXT, head_image TEXT, status INTEGER, role INTEGER, mail TEXT, referral_code TEXT, token TEXT);
CREATE TABLE item_icon_group (id INTEGER PRIMARY KEY, created_at TEXT, updated_at TEXT, icon TEXT, title TEXT, description TEXT, sort INTEGER, user_id INTEGER);
CREATE TABLE item_icon (id INTEGER PRIMARY KEY, created_at TEXT, updated_at TEXT, icon_json TEXT, title TEXT, url TEXT, lan_url TEXT, description TEXT, open_method INTEGER, sort INTEGER, item_icon_group_id INTEGER, user_id INTEGER);
CREATE TABLE user_config (user_id INTEGER PRIMARY KEY, panel_json TEXT, search_engine_json TEXT);
CREATE TABLE system_setting (id INTEGER PRIMARY KEY, config_name TEXT, config_value TEXT);
CREATE TABLE file (id INTEGER PRIMARY KEY, created_at TEXT, updated_at TEXT, src TEXT, user_id INTEGER, file_name TEXT, method INTEGER, ext TEXT);
''')
legacy_hash = hashlib.md5(hashlib.md5(hashlib.md5(b'legacy-password').hexdigest().encode()).hexdigest().encode()).hexdigest()
db.execute("INSERT INTO user VALUES (1,'2026-09-21','2026-09-21','legacy@example.com',?,?,?,?,?,?,?,?)", (legacy_hash, 'Legacy', '', 1, 1, 'legacy@example.com', '', '',))
db.execute("INSERT INTO item_icon_group VALUES (1,'2026-09-21','2026-09-21','folder','Legacy','',1,1)")
db.execute("INSERT INTO item_icon VALUES (1,'2026-09-21','2026-09-21','{\"itemType\":1,\"src\":\"/uploads/2026/09/21/icon.png\"}','Legacy icon','https://example.com','', '',1,1,1,1)")
db.execute("INSERT INTO user_config VALUES (1,'{\"theme\":\"dark\"}','{}')")
db.execute("INSERT INTO system_setting VALUES (1,'disclaimer','fixture')")
db.execute("INSERT INTO file VALUES (1,'2026-09-21','2026-09-21','/uploads/2026/09/21/icon.png',1,'icon.png',0,'.png')")
db.commit(); db.close(); print(root)
