import { createRequire } from 'node:module'
import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Env } from '../worker/env'
import worker from '../worker/index'

const DatabaseSync = createRequire(import.meta.url)('node:sqlite').DatabaseSync as new (filename: string) => any
const MIGRATIONS_DIR = new URL('../migrations/', import.meta.url)

class D1Mock {
  private readonly database = new DatabaseSync(':memory:')
  constructor() {
    for (const file of readdirSync(MIGRATIONS_DIR).filter(file => /^\d+.*\.sql$/.test(file)).sort())
      this.database.exec(readFileSync(new URL(file, MIGRATIONS_DIR.href), 'utf8'))
  }
  prepare(sql: string) {
    const database = this.database
    return { bind(...args: unknown[]) { return {
      async first<T>() { return (database.prepare(sql).get(...args) as T | undefined) ?? null },
      async all<T>() { return { results: database.prepare(sql).all(...args) as T[] } },
      async run() { const result = database.prepare(sql).run(...args); return { success: true, meta: { changes: result.changes, last_row_id: Number(result.lastInsertRowid) } } },
    } } }
  }
}

function env() { return { DB: new D1Mock(), ASSETS: { fetch: async () => new Response('asset') }, APP_NAME: 'test', SESSION_TTL_SECONDS: '3600', ALLOW_REGISTRATION: 'false' } as unknown as Env }
async function request(environment: Env, path: string, init: RequestInit = {}) {
  const response = await worker.fetch(new Request(`https://panel.test${path}`, init), environment, {} as ExecutionContext)
  return { response, body: await response.json() as any }
}
const json = (value: unknown, token?: string, method = 'POST'): RequestInit => ({ method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(value) })

describe('bookmarks API', () => {
  it('supports folders, CRUD, restore, tags and legacy webpage projection', async () => {
    const environment = env()
    const setup = await request(environment, '/api/setup', json({ username: 'bookmark@example.com', password: 'correct horse battery staple' }))
    const token = setup.body.data.token
    const folder = await request(environment, '/api/bookmark-folders', json({ name: 'Reading', description: 'Useful links' }, token))
    expect(folder.body.code).toBe(0)
    const folderId = folder.body.data.id
    const created = await request(environment, '/api/bookmarks', json({ folderId, title: 'Example', url: 'https://example.com', tags: ['docs', 'work'] }, token))
    expect(created.body.data).toMatchObject({ title: 'Example', folderId, tags: ['docs', 'work'] })
    const id = created.body.data.id
    const listed = await request(environment, '/api/bookmarks?tag=docs', { headers: { Authorization: `Bearer ${token}` } })
    expect(listed.body.data.count).toBe(1)
    expect((await request(environment, '/api/bookmarks?q=Exam', { headers: { Authorization: `Bearer ${token}` } })).body.data.count).toBe(1)
    const updated = await request(environment, `/api/bookmarks/${id}`, json({ title: 'Updated', tags: ['work'] }, token, 'PATCH'))
    expect(updated.body.data.title).toBe('Updated')
    expect((await request(environment, '/api/bookmarks/tags/summary', { headers: { Authorization: `Bearer ${token}` } })).body.data.list).toEqual([{ tag: 'work', count: 1 }])
    expect((await request(environment, '/api/bookmarks/tags/work', json({ name: 'dev' }, token, 'PATCH'))).body.code).toBe(0)
    expect((await request(environment, '/api/bookmarks/tags/dev', { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } })).body.code).toBe(0)
    expect((await request(environment, `/api/bookmarks/${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } })).body.code).toBe(0)
    expect((await request(environment, '/api/bookmarks', { headers: { Authorization: `Bearer ${token}` } })).body.data.count).toBe(0)
    expect((await request(environment, `/api/bookmarks/${id}/restore`, json({}, token))).body.data.title).toBe('Updated')
  })

  it('imports Sun-Panel JSON and exports Netscape HTML with real newlines', async () => {
    const environment = env()
    const setup = await request(environment, '/api/setup', json({ username: 'import@example.com', password: 'correct horse battery staple' }))
    const token = setup.body.data.token
    const imported = await request(environment, '/api/bookmarks/import', json({
      version: 1,
      folders: [{ name: 'Docs' }],
      bookmarks: [{ title: 'Example', url: 'https://example.com', tags: ['docs'], folderName: 'Docs' }],
    }, token))
    expect(imported.body.data.imported).toBe(1)
    const exported = await request(environment, '/api/bookmarks/export?format=netscape', { headers: { Authorization: `Bearer ${token}` } })
    expect(exported.body.data.content).toContain('<A HREF="https://example.com"')
    expect(exported.body.data.content).toContain('\n')
    expect(exported.body.data.content).not.toContain('\\n')
   })

  it('round-trips a Chrome bookmark tree and exposes incremental changes', async () => {
    const environment = env()
    const setup = await request(environment, '/api/setup', json({ username: 'chrome-sync@example.com', password: 'correct horse battery staple' }))
    const token = setup.body.data.token
    const saved = await request(environment, '/api/bookmarks/tree', json({ deviceId: 'laptop', clientRevision: 3, tree: {
      id: '0', type: 'folder', title: 'root', children: [{ id: '1', type: 'folder', title: 'Reading', children: [{ id: '2', title: 'Example', url: 'https://example.com', index: 0 }] }],
    } }, token))
    expect(saved.body.code).toBe(0)
    expect(saved.body.data.tree.children[0].children[0]).toMatchObject({ id: '2', title: 'Example', url: 'https://example.com' })
    const listed = await request(environment, '/api/bookmarks/tree?deviceId=laptop', { headers: { Authorization: `Bearer ${token}` } })
    expect(listed.body.data.nodes).toHaveLength(3)
    expect(listed.body.data.clientRevision).toBe(3)
    const delta = await request(environment, '/api/bookmarks/sync?deviceId=laptop&since=0', { headers: { Authorization: `Bearer ${token}` } })
    expect(delta.body.data.changes).toHaveLength(3)
  })

  it('preserves nested folders, ordering and non-http Chrome bookmark URLs', async () => {
    const environment = env()
    const setup = await request(environment, '/api/setup', json({ username: 'chrome-tree@example.com', password: 'correct horse battery staple' }))
    const token = setup.body.data.token
    const saved = await request(environment, '/api/bookmarks/tree', json({ deviceId: 'desktop', tree: {
      id: '0', type: 'folder', title: '', children: [
        { id: '1', type: 'folder', title: '书签栏', index: 0, children: [
          { id: '2', type: 'folder', title: '工具', index: 0, children: [
            { id: '3', title: '本地文档', url: 'file:///Users/example/readme.md', index: 0 },
            { id: '4', title: 'FTP', url: 'ftp://example.com/pub', index: 1 },
          ] },
        ] },
      ],
    } }, token))
    expect(saved.body.code).toBe(0)
    expect(saved.body.data.tree.children[0].children[0].children[1]).toMatchObject({ id: '4', url: 'ftp://example.com/pub', index: 1 })
  })
 })
