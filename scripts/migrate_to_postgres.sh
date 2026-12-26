#!/usr/bin/env bash
set -euo pipefail

: "${PGHOST:?set PGHOST}"
: "${PGPORT:?set PGPORT}"
: "${PGUSER:?set PGUSER}"
: "${PGPASSWORD:?set PGPASSWORD}"
: "${PGDATABASE:?set PGDATABASE}"

ROOT_DIR="${ROOT_DIR:-/opt/sun-panel}"
IMAGE="${IMAGE:-sun-panel-pg:latest}"
CONF="$ROOT_DIR/conf/conf.ini"
DB_DIR="$ROOT_DIR/database"

test -f "$DB_DIR/database.db" || { echo "SQLite database not found: $DB_DIR/database.db" >&2; exit 1; }
test -f "$CONF" || { echo "Config not found: $CONF" >&2; exit 1; }

cp -a "$CONF" "$CONF.sqlite-backup-$(date +%Y%m%d%H%M%S)"

echo "Migrating SQLite into PostgreSQL..."
docker run --rm --network host \
  -v "$DB_DIR:/app/database:ro" \
  -e SQLITE_PATH=/app/database/database.db \
  -e PGHOST -e PGPORT -e PGUSER -e PGPASSWORD -e PGDATABASE \
  -e PGSSLMODE="${PGSSLMODE:-disable}" \
  "$IMAGE" /app/migrate-pg

python3 - "$CONF" "$PGHOST" "$PGPORT" "$PGUSER" "$PGPASSWORD" "$PGDATABASE" "${PGSSLMODE:-disable}" <<'PY'
from pathlib import Path
import sys

path, host, port, user, password, database, sslmode = sys.argv[1:]
lines = Path(path).read_text().splitlines()
section = None
out = []
seen = set()
for line in lines:
    stripped = line.strip()
    if stripped.startswith('[') and stripped.endswith(']'):
        section = stripped[1:-1]
    if section == 'base' and stripped.startswith('database_drive='):
        out.append('database_drive=postgres')
        continue
    if section == 'postgres' and '=' in stripped and not stripped.startswith('#'):
        key = stripped.split('=', 1)[0].strip()
        values = {'host': host, 'port': port, 'username': user, 'password': password,
                  'db_name': database, 'ssl_mode': sslmode}
        if key in values:
            out.append(f'{key}={values[key]}')
            seen.add(key)
            continue
    out.append(line)
if '[postgres]' not in lines:
    out += ['', '[postgres]', f'host={host}', f'port={port}', f'username={user}',
            f'password={password}', f'db_name={database}', f'ssl_mode={sslmode}',
            'wait_timeout=3600']
Path(path).write_text('\n'.join(out) + '\n')
PY

docker compose -f "$ROOT_DIR/docker-compose.yml" up -d
echo "PostgreSQL migration and restart completed."
