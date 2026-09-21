#!/usr/bin/env python3
"""Migrate a legacy Sun-Panel SQLite database into D1 and uploads into R2.

The default is a dry run. Use --apply only after reviewing the generated report.
The script uses INSERT OR IGNORE plus migration_records, so rerunning it is safe.
"""
import argparse, datetime, json, os, pathlib, shutil, sqlite3, subprocess, tempfile

def sql(value):
    if value is None: return 'NULL'
    if isinstance(value, bool): return '1' if value else '0'
    if isinstance(value, (int, float)): return str(value)
    return "'" + str(value).replace("'", "''") + "'"

def table_names(db):
    return {r[0] for r in db.execute("select name from sqlite_master where type='table'")}

def col(row, key, default=None):
    return row[key] if key in row.keys() else default

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--db', required=True, help='legacy service/database/database.db')
    parser.add_argument('--uploads-dir', default='uploads')
    parser.add_argument('--d1-name', default='sun-panel-db')
    parser.add_argument('--r2-bucket', default='sun-panel-uploads')
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--local', action='store_true', help='apply to Wrangler local D1/R2 instead of remote resources')
    parser.add_argument('--persist-to', help='Wrangler local persistence directory')
    parser.add_argument('--report', default='legacy-migration-report.json')
    args = parser.parse_args()
    db = sqlite3.connect(args.db); db.row_factory = sqlite3.Row
    tables = table_names(db); now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    statements, files, report = [], [], {'source': os.path.abspath(args.db), 'startedAt': now, 'dryRun': not args.apply, 'counts': {}, 'errors': []}
    ids = {}

    def add(table, source_id, statement):
        statements.append(statement)
        statements.append(f"INSERT OR IGNORE INTO migration_records(source, source_id, target_table) VALUES ('legacy', {sql(str(source_id))}, {sql(table)});")

    if 'user' in tables:
        for row in db.execute('select * from user'):
            try:
                statement = "INSERT OR IGNORE INTO users(id, created_at, updated_at, username, password_hash, legacy_password, name, head_image, status, role, mail, referral_code) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s);" % (
                    (col(row,'id'), sql(col(row,'created_at') or now), sql(col(row,'updated_at') or now), sql(col(row,'username','')), sql(col(row,'password','')), sql(col(row,'password','')), sql(col(row,'name','')), sql(col(row,'head_image','')), col(row,'status',1) or 1, col(row,'role',2) or 2, sql(col(row,'mail','')), sql(col(row,'referral_code',''))))
                add('users', col(row,'id'), statement); ids[col(row,'id')] = col(row,'id')
            except Exception as error: report['errors'].append({'table':'user','id':col(row,'id'),'error':str(error)})
    report['counts']['users'] = len(ids)

    mappings = [('item_icon_group', 'item_icon_groups'), ('item_icon', 'item_icons'), ('module_config', 'module_configs'), ('user_config', 'user_configs'), ('system_setting', 'system_settings'), ('sso_config', 'sso_configs'), ('user_auth', 'user_auth'), ('notice', 'notices')]
    for source, target in mappings:
        count = 0
        if source not in tables: report['counts'][target] = 0; continue
        for row in db.execute(f'select * from "{source}"'):
            try:
                if target == 'item_icon_groups':
                    add(target, col(row,'id'), "INSERT OR IGNORE INTO item_icon_groups(id,created_at,updated_at,icon,title,description,sort,user_id) VALUES (%s,%s,%s,%s,%s,%s,%s,%s);" % (col(row,'id'),sql(col(row,'created_at') or now),sql(col(row,'updated_at') or now),sql(col(row,'icon','')),sql(col(row,'title','')),sql(col(row,'description','')),col(row,'sort',0) or 0,col(row,'user_id',0) or 0))
                elif target == 'item_icons':
                    add(target, col(row,'id'), "INSERT OR IGNORE INTO item_icons(id,created_at,updated_at,icon_json,title,url,lan_url,description,open_method,sort,item_icon_group_id,user_id) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s);" % (col(row,'id'),sql(col(row,'created_at') or now),sql(col(row,'updated_at') or now),sql(col(row,'icon_json') or '{}'),sql(col(row,'title','')),sql(col(row,'url','')),sql(col(row,'lan_url','')),sql(col(row,'description','')),col(row,'open_method',1) or 1,col(row,'sort',9999) or 9999,col(row,'item_icon_group_id',0) or 0,col(row,'user_id',0) or 0))
                elif target == 'module_configs':
                    add(target, col(row,'id'), "INSERT OR IGNORE INTO module_configs(id,created_at,updated_at,user_id,name,value_json) VALUES (%s,%s,%s,%s,%s,%s);" % (col(row,'id'),sql(col(row,'created_at') or now),sql(col(row,'updated_at') or now),col(row,'user_id',0) or 0,sql(col(row,'name','')),sql(col(row,'value_json') or '{}')))
                elif target == 'user_configs':
                    add(target, col(row,'user_id'), "INSERT OR IGNORE INTO user_configs(user_id,panel_json,search_engine_json,updated_at) VALUES (%s,%s,%s,%s);" % (col(row,'user_id'),sql(col(row,'panel_json') or '{}'),sql(col(row,'search_engine_json') or '{}'),sql(col(row,'updated_at') or now)))
                elif target == 'system_settings':
                    add(target, col(row,'id'), "INSERT OR IGNORE INTO system_settings(id,config_name,config_value,updated_at) VALUES (%s,%s,%s,%s);" % (col(row,'id'),sql(col(row,'config_name','')),sql(col(row,'config_value','')),sql(now)))
                elif target == 'sso_configs':
                    add(target, col(row,'id'), "INSERT OR IGNORE INTO sso_configs(id,created_at,updated_at,provider,enabled,name,client_id,issuer_url,saml_metadata,ext) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s);" % (col(row,'id'),sql(col(row,'created_at') or now),sql(col(row,'updated_at') or now),sql(col(row,'provider','')),col(row,'enabled',0) or 0,sql(col(row,'name','')),sql(col(row,'client_id','')),sql(col(row,'issuer_url','')),sql(col(row,'saml_metadata','')),sql(col(row,'ext',''))))
                elif target == 'user_auth':
                    add(target, col(row,'id'), "INSERT OR IGNORE INTO user_auth(id,created_at,updated_at,user_id,provider,provider_uid) VALUES (%s,%s,%s,%s,%s,%s);" % (col(row,'id'),sql(col(row,'created_at') or now),sql(col(row,'updated_at') or now),col(row,'user_id'),sql(col(row,'provider','')),sql(col(row,'provider_uid',''))))
                elif target == 'notices':
                    add(target, col(row,'id'), "INSERT OR IGNORE INTO notices(id,created_at,updated_at,title,content,display_type,one_read,url,is_login,user_id) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s);" % (col(row,'id'),sql(col(row,'created_at') or now),sql(col(row,'updated_at') or now),sql(col(row,'title','')),sql(col(row,'content','')),col(row,'display_type',1) or 1,col(row,'one_read',0) or 0,sql(col(row,'url','')),col(row,'is_login',0) or 0,col(row,'user_id')))
                count += 1
            except Exception as error: report['errors'].append({'table':source,'id':col(row,'id'),'error':str(error)})
        report['counts'][target] = count

    upload_root = pathlib.Path(args.uploads_dir)
    referenced = set()
    if 'file' in tables:
        for row in db.execute('select * from file'):
            source = str(col(row, 'src', '')).lstrip('/')
            if source.startswith('uploads/'): source = source[8:]
            source_path = upload_root / source
            if not source_path.exists(): source_path = upload_root / pathlib.Path(source).name
            if not source_path.exists():
                report['errors'].append({'table':'file','id':col(row,'id'),'error':f'file not found: {source}'}); continue
            rel = source_path.relative_to(upload_root).as_posix(); referenced.add(str(source_path.resolve())); key = f'legacy/{rel}'
            files.append({'path':str(source_path), 'key':key})
            statement = "INSERT OR IGNORE INTO files(id,user_id,object_key,file_name,content_type,size,ext) VALUES (%s,%s,%s,%s,%s,%s,%s);" % (col(row,'id'),col(row,'user_id',0) or 0,sql(key),sql(col(row,'file_name') or source_path.name),sql('application/octet-stream'),source_path.stat().st_size,sql(col(row,'ext') or source_path.suffix.lower()))
            add('files', col(row,'id'), statement)
    orphan_uploads = []
    if upload_root.exists():
        for path in upload_root.rglob('*'):
            if path.is_file() and str(path.resolve()) not in referenced:
                orphan_uploads.append(str(path))
                files.append({'path':str(path), 'key':f'legacy/orphans/{path.relative_to(upload_root).as_posix()}'})
    report['counts']['files'] = len(files) - len(orphan_uploads)
    report['counts']['orphanUploads'] = len(orphan_uploads)
    report['sqlStatements'] = len(statements)
    with tempfile.NamedTemporaryFile('w', suffix='.sql', delete=False) as out:
        out.write('\n'.join(statements)); sql_path = out.name
    if args.apply:
        location = '--local' if args.local else '--remote'
        persist = ['--persist-to', args.persist_to] if args.persist_to else []
        subprocess.run(['npx','wrangler','d1','execute',args.d1_name,location,'--file',sql_path,*persist], check=True)
        for item in files:
            subprocess.run(['npx','wrangler','r2','object','put',f"{args.r2_bucket}/{item['key']}",'--local','--file',item['path'],*persist], check=True)
    report['sqlFile'] = sql_path; report['finishedAt'] = datetime.datetime.now(datetime.timezone.utc).isoformat()
    pathlib.Path(args.report).write_text(json.dumps(report, indent=2), encoding='utf-8')
    print(json.dumps(report, indent=2))
    if report['errors']: return 2

if __name__ == '__main__': raise SystemExit(main())
