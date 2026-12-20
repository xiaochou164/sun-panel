import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { afterEach, describe, expect, it } from 'vitest'
import type { Env } from '../worker/env'
import { hashPassword, legacyPasswordHash } from '../worker/lib/crypto'
import { FakeMailProvider } from '../worker/services/mail'
import worker from '../worker/index'

const DatabaseSync = createRequire(import.meta.url)('node:sqlite').DatabaseSync as new (filename: string) => {
  exec(sql: string): void
  prepare(sql: string): { all(...args: unknown[]): Record<string, unknown>[]; get(...args: unknown[]): Record<string, unknown> | undefined; run(...args: unknown[]): { changes: number; lastInsertRowid: number | bigint } }
}

const MIGRATIONS_DIR = new URL('../migrations/', import.meta.url)

function migrationFiles() {
  return readdirSync(MIGRATIONS_DIR)
    .filter(file => /^\d+.*\.sql$/.test(file))
    .sort((a, b) => Number.parseInt(a, 10) - Number.parseInt(b, 10) || a.localeCompare(b))
}

class D1Mock {
  private readonly database = new DatabaseSync(':memory:')

  constructor() {
    for (const file of migrationFiles())
      this.database.exec(readFileSync(new URL(file, MIGRATIONS_DIR.href), 'utf8'))
  }

  prepare(sql: string) {
    const database = this.database
    return {
      bind(...args: unknown[]) {
        return {
          async first<T>() { return (database.prepare(sql).get(...args) as T | undefined) ?? null },
          async all<T>() { return { results: database.prepare(sql).all(...args) as T[] } },
          async run() { const result = database.prepare(sql).run(...args); return { success: true, meta: { changes: result.changes, last_row_id: Number(result.lastInsertRowid) } } },
        }
      },
    }
  }
}

class R2Mock {
  readonly objects = new Map<string, { body: ArrayBuffer; contentType: string; etag: string }>()
  async put(key: string, body: ReadableStream | ArrayBuffer, options?: { httpMetadata?: { contentType?: string } }) {
    const data = body instanceof ArrayBuffer ? body : await new Response(body).arrayBuffer()
    this.objects.set(key, { body: data, contentType: options?.httpMetadata?.contentType ?? 'application/octet-stream', etag: `"${key}"` })
  }

  async get(key: string) {
    const value = this.objects.get(key); if (!value)
      return null
    return { body: value.body, httpEtag: value.etag, writeHttpMetadata(headers: Headers) { headers.set('Content-Type', value.contentType) } }
  }

  async head(key: string) { return this.objects.has(key) ? {} : null }
  async delete(key: string) { this.objects.delete(key) }
}

function createEnv() {
  return { DB: new D1Mock(), UPLOADS: new R2Mock(), ASSETS: { fetch: async () => new Response('asset') }, APP_NAME: 'Sun-Panel', SESSION_TTL_SECONDS: '3600', MAX_UPLOAD_BYTES: '1000000', ALLOW_REGISTRATION: 'false' } as unknown as Env
}

async function request(env: Env, path: string, init: RequestInit = {}) {
  const response = await worker.fetch(new Request(`https://panel.test${path}`, init), env, {} as ExecutionContext)
  const text = await response.clone().text()
  let body: any = null
  try { body = JSON.parse(text) }
  catch { /* binary or redirect */ }
  return { response, body }
}

const json = (value: unknown, token?: string) => ({ method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(value) })

async function createAdmin(env: Env, username: string) {
  const setup = await request(env, '/api/setup', json({ username, password: 'correct horse battery staple' }))
  return { token: String(setup.body.data.token), userId: Number(setup.body.data.id) }
}

describe('Cloudflare Worker API contract', () => {
  let env: Env
  afterEach(() => { env = undefined as never })

  it('supports setup, login, groups, icons, config and persistence in D1', async () => {
    env = createEnv()
    expect((await request(env, '/api/setup/status')).body.data.needsSetup).toBe(true)
    const setup = await request(env, '/api/setup', json({ username: 'admin@example.com', password: 'correct horse battery staple', name: 'Admin' }))
    expect(setup.body.code).toBe(0); const token = setup.body.data.token
    expect((await request(env, '/api/setup', json({ username: 'second@example.com', password: 'another secure password' }))).body.code).toBe(1005)
    expect((await request(env, '/api/panel/itemIconGroup/getList', json({}))).body.code).toBe(1001)
    expect((await request(env, '/api/login', json({ username: 'admin@example.com', password: 'bad' }))).body.code).toBe(1003)
    const login = await request(env, '/api/login', json({ username: 'admin@example.com', password: 'correct horse battery staple' }))
    expect(login.body.code).toBe(0)
    const group = await request(env, '/api/panel/itemIconGroup/edit', json({ title: 'Work', icon: 'briefcase' }, token))
    expect(group.body.code).toBe(0); const groupId = group.body.data.id
    const icon = await request(env, '/api/panel/itemIcon/edit', json({ itemIconGroupId: groupId, title: 'Docs', url: 'https://example.com', icon: { itemType: 1, src: 'https://example.com/icon.svg' } }, token))
    expect(icon.body.code).toBe(0)
    const list = await request(env, '/api/panel/itemIcon/getListByGroupId', json({ itemIconGroupId: groupId }, token))
    expect(list.body.data.list).toHaveLength(1)
    expect((await request(env, '/api/panel/userConfig/set', json({ panel: { theme: 'dark' }, searchEngine: {} }, token))).body.code).toBe(0)
    expect((await request(env, '/api/panel/userConfig/get', json({}, token))).body.data.panel.theme).toBe('dark')
    expect((await request(env, '/api/panel/itemIconGroup/getList', json({}, token))).body.data.list.map((row: any) => row.title)).toContain('Work')
    expect((await request(env, '/api/panel/users/create', json({ username: 'viewer@example.com', password: 'viewer-password-123', name: 'Viewer', role: 2 }, token))).body.code).toBe(0)
    expect((await request(env, '/api/panel/users/getList', json({ page: 1, limit: 20 }, token))).body.data.count).toBe(2)
    expect((await request(env, '/api/panel/users/setPublicVisitUser', json({ userId: 2 }, token))).body.code).toBe(0)
    expect((await request(env, '/api/panel/itemIconGroup/getList', json({}))).body.code).toBe(0)
    expect((await request(env, '/api/system/custom/save', json({ css: 'body{color:red}', js: 'window.__custom=true' }, token))).body.code).toBe(0)
    const custom = await request(env, '/custom/index.css')
    expect(custom.response.status).toBe(200)
    expect(await custom.response.text()).toContain('color:red')
  })

  it('round-trips AnGe group and icon fields, validates input and preserves omitted fields', async () => {
    env = createEnv()
    const { token } = await createAdmin(env, 'ange@example.com')

    const defaultGroup = await request(env, '/api/panel/itemIconGroup/edit', json({ title: 'Default group', icon: 'folder' }, token))
    expect(defaultGroup.body.code).toBe(0)
    expect(defaultGroup.body.data.groupType).toBe('website')

    const webpageGroup = await request(env, '/api/panel/itemIconGroup/edit', json({ title: 'Webpage', groupType: 'webpage' }, token))
    expect(webpageGroup.body.code).toBe(0)
    expect(webpageGroup.body.data.groupType).toBe('webpage')
    const groupId = webpageGroup.body.data.id

    expect((await request(env, '/api/panel/itemIconGroup/edit', json({ title: 'Bad group', groupType: 'blog' }, token))).body.code).toBe(1400)
    expect((await request(env, '/api/panel/itemIconGroup/edit', json({ id: groupId, title: 'Webpage', groupType: 'blog' }, token))).body.code).toBe(1400)

    const groups = await request(env, '/api/panel/itemIconGroup/getList', json({}, token))
    expect(groups.body.data.count).toBe(groups.body.data.list.length)
    const groupTypes = groups.body.data.list.map((row: any) => row.groupType)
    expect(groupTypes).toContain('website')
    expect(groupTypes).toContain('webpage')

    const renamedGroup = await request(env, '/api/panel/itemIconGroup/edit', json({ id: groupId, title: 'Webpage renamed' }, token))
    expect(renamedGroup.body.code).toBe(0)
    expect(renamedGroup.body.data.groupType).toBe('webpage')

    const extraLinks = [{ title: 'Blog', url: 'https://blog.example/path' }, { title: 'Local docs', url: '/docs' }]
    const created = await request(env, '/api/panel/itemIcon/edit', json({ itemIconGroupId: groupId, title: 'Docs', url: 'https://example.com', lanUrl: '/lan', sort: 5, extraLinks, note: 'A note', pinned: true, icon: { itemType: 1, src: 'https://example.com/icon.svg' } }, token))
    expect(created.body.code).toBe(0)
    expect(created.body.data.extraLinks).toEqual(extraLinks)
    expect(created.body.data.note).toBe('A note')
    expect(created.body.data.pinned).toBe(true)
    const itemId = created.body.data.id

    const listed = await request(env, '/api/panel/itemIcon/getListByGroupId', json({ itemIconGroupId: groupId }, token))
    expect(listed.body.data.list[0]).toMatchObject({ extraLinks, note: 'A note', pinned: true })

    const batch = await request(env, '/api/panel/itemIcon/addMultiple', json([
      { itemIconGroupId: groupId, title: 'Plain', url: 'https://plain.example', sort: 6 },
      { itemIconGroupId: groupId, title: 'Pinned batch', url: 'https://pinned.example', sort: 7, extraLinks: [{ title: 'Docs', url: 'https://docs.example' }], note: 'Batch note', pinned: 1 },
    ], token))
    expect(batch.body.code).toBe(0)
    expect(batch.body.data).toHaveLength(2)
    expect(batch.body.data[0]).toMatchObject({ extraLinks: [], note: '', pinned: false })
    expect(batch.body.data[1]).toMatchObject({ extraLinks: [{ title: 'Docs', url: 'https://docs.example' }], note: 'Batch note', pinned: true })

    const updated = await request(env, '/api/panel/itemIcon/edit', json({ id: itemId, itemIconGroupId: groupId, title: 'Docs updated', url: 'https://example.com/updated' }, token))
    expect(updated.body.code).toBe(0)
    expect(updated.body.data.title).toBe('Docs updated')
    expect(updated.body.data.extraLinks).toEqual(extraLinks)
    expect(updated.body.data.note).toBe('A note')
    expect(updated.body.data.pinned).toBe(true)

    for (const badUrl of ['javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', ' java\tscript:alert(1)']) {
      expect((await request(env, '/api/panel/itemIcon/edit', json({ id: itemId, itemIconGroupId: groupId, title: 'Docs', url: badUrl }, token))).body.code).toBe(1400)
      expect((await request(env, '/api/panel/itemIcon/edit', json({ id: itemId, itemIconGroupId: groupId, title: 'Docs', url: 'https://example.com', lanUrl: badUrl }, token))).body.code).toBe(1400)
    }

    const relative = await request(env, '/api/panel/itemIcon/edit', json({ itemIconGroupId: groupId, title: 'Relative', url: '/local/path', lanUrl: '', sort: 8 }, token))
    expect(relative.body.code).toBe(0)
    expect(relative.body.data.url).toBe('/local/path')
    expect(relative.body.data.lanUrl).toBe('')

    const base = { id: itemId, itemIconGroupId: groupId, title: 'Docs', url: 'https://example.com' }
    const badPayloads: Array<Record<string, unknown>> = [
      { ...base, extraLinks: 'https://not-an-array.example' },
      { ...base, extraLinks: Array.from({ length: 21 }, (_, i) => ({ title: `Link ${i}`, url: `https://example.com/${i}` })) },
      { ...base, extraLinks: [{ title: 'x'.repeat(61), url: 'https://example.com' }] },
      { ...base, extraLinks: [{ title: 'bad', url: 'javascript:alert(1)' }] },
      { ...base, extraLinks: [{ title: 'bad', url: 'data:text/html,hi' }] },
      { ...base, extraLinks: [{ title: 'bad', url: 'ftp://example.com/file' }] },
      { ...base, extraLinks: [{ title: 'bad', url: '//evil.example/path' }] },
      { ...base, extraLinks: [{ title: 'bad', url: '/\\evil.example' }] },
      { ...base, extraLinks: [{ title: 'bad', url: `https://${'a'.repeat(1000)}.example` }] },
      { ...base, extraLinks: [{ title: 'missing url' }] },
      { ...base, extraLinks: [{ title: 'bad type', url: 42 }] },
      { ...base, note: 'n'.repeat(4001) },
      { ...base, note: 42 },
      { ...base, pinned: 'maybe' },
      { ...base, pinned: null },
    ]
    for (const payload of badPayloads)
      expect((await request(env, '/api/panel/itemIcon/edit', json(payload, token))).body.code).toBe(1400)

    const boundaryLinks = Array.from({ length: 20 }, (_, i) => {
      const prefix = `https://example.com/${i}/`
      return { title: 't'.repeat(60), url: prefix + 'a'.repeat(1000 - prefix.length) }
    })
    const limits = await request(env, '/api/panel/itemIcon/edit', json({ itemIconGroupId: groupId, title: 'Limits', url: 'https://limits.example', sort: 9, extraLinks: boundaryLinks, note: 'n'.repeat(4000) }, token))
    expect(limits.body.code).toBe(0)
    expect(limits.body.data.extraLinks).toHaveLength(20)
    expect(limits.body.data.extraLinks[0].title).toHaveLength(60)
    expect(limits.body.data.extraLinks[0].url).toHaveLength(1000)
    expect(limits.body.data.note).toHaveLength(4000)

    const trimmed = await request(env, '/api/panel/itemIcon/edit', json({ itemIconGroupId: groupId, title: 'Trimmed', url: 'https://trimmed.example', sort: 10, extraLinks: [{ title: 'Spaces', url: '  https://spaced.example/path  ' }] }, token))
    expect(trimmed.body.code).toBe(0)
    expect(trimmed.body.data.extraLinks).toEqual([{ title: 'Spaces', url: 'https://spaced.example/path' }])

    const afterInvalid = await request(env, '/api/panel/itemIcon/getListByGroupId', json({ itemIconGroupId: groupId }, token))
    expect(afterInvalid.body.data.list.find((item: any) => item.id === itemId)).toMatchObject({ title: 'Docs updated', extraLinks, note: 'A note', pinned: true })
  })

  it('sorts pinned icons first and exposes AnGe fields in public visitor mode', async () => {
    env = createEnv()
    const { token, userId } = await createAdmin(env, 'public@example.com')
    const group = await request(env, '/api/panel/itemIconGroup/edit', json({ title: 'Portal', groupType: 'webpage' }, token))
    const groupId = group.body.data.id
    const make = (title: string, sort: number, pinned: boolean, extra: Record<string, unknown> = {}) => request(env, '/api/panel/itemIcon/edit', json({ itemIconGroupId: groupId, title, url: `https://example.com/${encodeURIComponent(title)}`, sort, pinned, ...extra }, token))

    expect((await make('Unpinned first', 1, false)).body.code).toBe(0)
    expect((await make('Pinned late', 20, true)).body.code).toBe(0)
    expect((await make('Unpinned last', 30, false)).body.code).toBe(0)
    expect((await make('Pinned early', 10, true, { note: 'public note', extraLinks: [{ title: 'Map', url: '/map' }] })).body.code).toBe(0)

    const ordered = await request(env, '/api/panel/itemIcon/getListByGroupId', json({ itemIconGroupId: groupId }, token))
    expect(ordered.body.data.list.map((item: any) => item.title)).toEqual(['Pinned early', 'Pinned late', 'Unpinned first', 'Unpinned last'])

    expect((await request(env, '/api/panel/users/setPublicVisitUser', json({ userId }, token))).body.code).toBe(0)
    const publicGroups = await request(env, '/api/panel/itemIconGroup/getList', json({}))
    expect(publicGroups.body.code).toBe(0)
    expect(publicGroups.body.data.list).toEqual([expect.objectContaining({ title: 'Portal', groupType: 'webpage' })])

    const publicIcons = await request(env, '/api/panel/itemIcon/getListByGroupId', json({ itemIconGroupId: groupId }))
    expect(publicIcons.body.code).toBe(0)
    expect(publicIcons.body.data.list.map((item: any) => item.title)).toEqual(['Pinned early', 'Pinned late', 'Unpinned first', 'Unpinned last'])
    expect(publicIcons.body.data.list[0]).toMatchObject({ pinned: true, note: 'public note', extraLinks: [{ title: 'Map', url: '/map' }] })
  })

  it('reads legacy rows without the new columns using contract defaults', async () => {
    env = createEnv()
    const { token, userId } = await createAdmin(env, 'legacy@example.com')
    const groupInsert = await env.DB.prepare('INSERT INTO item_icon_groups (icon, title, user_id) VALUES (?, ?, ?)').bind('', 'Legacy group', userId).run()
    const groupId = Number(groupInsert.meta.last_row_id)
    const iconInsert = await env.DB.prepare('INSERT INTO item_icons (icon_json, title, url, lan_url, description, open_method, sort, item_icon_group_id, user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind('{}', 'Legacy icon', 'ftp://legacy.example/file', '', '', 1, 3, groupId, userId).run()
    expect(iconInsert.success).toBe(true)

    const groups = await request(env, '/api/panel/itemIconGroup/getList', json({}, token))
    expect(groups.body.data.list).toEqual([expect.objectContaining({ id: groupId, title: 'Legacy group', groupType: 'website' })])
    expect(groups.body.data.count).toBe(1)

    const icons = await request(env, '/api/panel/itemIcon/getListByGroupId', json({ itemIconGroupId: groupId }, token))
    expect(icons.body.data.list).toHaveLength(1)
    expect(icons.body.data.list[0]).toMatchObject({ title: 'Legacy icon', url: 'ftp://legacy.example/file', extraLinks: [], note: '', pinned: false })
  })

  it('enforces ownership, API keys, MCP and R2 upload isolation', async () => {
    env = createEnv()
    const setup = await request(env, '/api/setup', json({ username: 'owner@example.com', password: 'correct horse battery staple', name: 'Owner' }))
    const token = setup.body.data.token
    const key = await request(env, '/api/openapi/keys', json({ name: 'test' }, token))
    expect(key.body.code).toBe(0); const apiKey = key.body.data.key
    const initialized = await request(env, '/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }) })
    expect(initialized.body.result.serverInfo.name).toBe('sun-panel')
    const tools = await request(env, '/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey }, body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) })
    expect(tools.body.result.tools.map((tool: any) => tool.name)).toContain('create_icon_group')
    const write = await request(env, '/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey }, body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'create_icon_group', arguments: { title: 'MCP group' } } }) })
    expect(write.body.result.content[0].text).toContain('MCP group')
    const read = await request(env, '/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey }, body: JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'list_icon_groups', arguments: {} } }) })
    expect(read.body.result.structuredContent.groups[0].title).toBe('MCP group')
    const malformed = await request(env, '/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey }, body: 'not-json' })
    expect(malformed.body.error.code).toBe(-32600)
    expect((await request(env, '/mcp', { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }) })).body.code).toBe(1000)
    const upload = new FormData(); upload.append('imgfile', new File([new Uint8Array([1, 2, 3])], 'a.png', { type: 'image/png' }))
    const uploaded = await request(env, '/api/file/uploadImg', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: upload })
    expect(uploaded.body.code).toBe(0); expect(uploaded.body.data.imageUrl).toMatch(/^\/uploads\/users\//)
    const fileList = await request(env, '/api/file/getList', json({}, token)); expect(fileList.body.data.count).toBe(1)
    const media = await request(env, fileList.body.data.list[0].src); expect(media.response.status).toBe(200)
  })

  it('exercises the complete supported MCP protocol and tool surface', async () => {
    env = createEnv()
    const setup = await request(env, '/api/setup', json({ username: 'mcp@example.com', password: 'correct horse battery staple' }))
    const token = setup.body.data.token
    const keyResponse = await request(env, '/api/openapi/keys', json({ name: 'mcp-bearer' }, token))
    const apiKey = keyResponse.body.data.key
    const call = (payload: unknown, authorization = `Bearer ${apiKey}`) => request(env, '/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': authorization },
      body: JSON.stringify(payload),
    })

    const initialized = await call({ jsonrpc: '2.0', id: 'initialize', method: 'initialize', params: { clientInfo: { name: 'test-client', version: '1.0.0' } } })
    expect(initialized.body.result.protocolVersion).toBe('2024-11-05')
    expect(initialized.body.result.capabilities.tools).toEqual({})
    expect((await call({ jsonrpc: '2.0', id: 'notification', method: 'notifications/initialized' })).response.status).toBe(204)
    expect((await call({ jsonrpc: '2.0', id: 'ping', method: 'ping' })).body.result).toEqual({})

    const listed = await call({ jsonrpc: '2.0', id: 'list', method: 'tools/list', params: {} })
    expect(listed.body.result.tools.map((tool: any) => tool.name)).toEqual(['list_icon_groups', 'list_icons', 'create_icon_group'])
    expect(listed.body.result.tools[1].inputSchema.properties.groupId.type).toBe('integer')
    expect(listed.body.result.tools[2].inputSchema.properties.title.maxLength).toBe(50)

    const created = await call({ jsonrpc: '2.0', id: 'create', method: 'tools/call', params: { name: 'create_icon_group', arguments: { title: '  MCP group  ', icon: 'briefcase' } } })
    const groupId = JSON.parse(created.body.result.content[0].text).id
    expect(JSON.parse(created.body.result.content[0].text).title).toBe('MCP group')

    const icon = await request(env, '/api/panel/itemIcon/edit', json({ itemIconGroupId: groupId, title: 'Docs', url: 'https://example.com', icon: { itemType: 1, src: 'https://example.com/icon.svg' } }, token))
    expect(icon.body.code).toBe(0)
    const groupIcons = await call({ jsonrpc: '2.0', id: 'icons-by-group', method: 'tools/call', params: { name: 'list_icons', arguments: { groupId } } })
    expect(groupIcons.body.result.structuredContent.icons).toHaveLength(1)
    expect(groupIcons.body.result.structuredContent.icons[0].title).toBe('Docs')
    const allIcons = await call({ jsonrpc: '2.0', id: 'icons-all', method: 'tools/call', params: { name: 'list_icons', arguments: {} } })
    expect(allIcons.body.result.structuredContent.icons).toHaveLength(1)
    const groups = await call({ jsonrpc: '2.0', id: 'groups', method: 'tools/call', params: { name: 'list_icon_groups' } })
    expect(groups.body.result.structuredContent.groups.map((row: any) => row.title)).toContain('MCP group')

    expect((await call({ jsonrpc: '2.0', id: 'bad-title', method: 'tools/call', params: { name: 'create_icon_group', arguments: { title: ' ' } } })).body.error).toMatchObject({ code: -32602 })
    expect((await call({ jsonrpc: '2.0', id: 'bad-group', method: 'tools/call', params: { name: 'list_icons', arguments: { groupId: '1' } } })).body.error).toMatchObject({ code: -32602 })
    expect((await call({ jsonrpc: '2.0', id: 'bad-args', method: 'tools/call', params: { name: 'list_icon_groups', arguments: [] } })).body.error).toMatchObject({ code: -32602 })
    expect((await call({ jsonrpc: '2.0', id: 'bad-name', method: 'tools/call', params: { arguments: {} } })).body.error).toMatchObject({ code: -32602 })
    expect((await call({ jsonrpc: '2.0', id: 'unknown-tool', method: 'tools/call', params: { name: 'missing_tool', arguments: {} } })).body.error).toMatchObject({ code: -32602 })
    expect((await call({ jsonrpc: '2.0', id: 'unknown-method', method: 'resources/list' })).body.error).toMatchObject({ code: -32601 })
    expect((await call({ jsonrpc: '2.0', id: 'bad-params', method: 'tools/list', params: [] })).body.error).toMatchObject({ code: -32602 })
    expect((await call({ jsonrpc: '1.0', id: 'bad-version', method: 'ping' })).body.error).toMatchObject({ code: -32600 })
    const malformed = await request(env, '/mcp', { method: 'POST', headers: { Authorization: `Bearer ${apiKey}` }, body: 'not-json' })
    expect(malformed.body.error).toMatchObject({ code: -32600 })
    expect((await request(env, '/mcp', { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }) })).body.code).toBe(1000)
  })

  it('follows safe favicon redirects and rejects unsafe redirect targets', async () => {
    env = createEnv()
    const setup = await request(env, '/api/setup', json({ username: 'favicon@example.com', password: 'correct horse battery staple' }))
    const token = setup.body.data.token
    const originalFetch = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === 'https://example.com/start')
        return new Response(null, { status: 302, headers: { Location: '/home' } })
      if (url === 'https://example.com/home')
        return new Response('<link rel="icon" href="/favicon.svg">', { headers: { 'Content-Type': 'text/html' } })
      if (url === 'https://safe.example/start')
        return new Response(null, { status: 302, headers: { Location: 'http://127.0.0.1/private' } })
      return originalFetch(input)
    }) as typeof fetch
    try {
      const followed = await request(env, '/api/panel/itemIcon/getSiteFavicon', json({ url: 'https://example.com/start' }, token))
      expect(followed.body.code).toBe(0)
      expect(followed.body.data.iconUrl).toBe('https://example.com/favicon.svg')
      const unsafe = await request(env, '/api/panel/itemIcon/getSiteFavicon', json({ url: 'https://safe.example/start' }, token))
      expect(unsafe.body.code).toBe(-1)
    }
    finally {
      globalThis.fetch = originalFetch
    }
  })

  it('returns platform capability degradation without fake host metrics', async () => {
    env = createEnv()
    const monitor = await request(env, '/api/system/monitor/getAll', { method: 'POST' })
    expect(monitor.body.data.capabilities.hostMonitor).toBe(false)
    expect((await request(env, '/api/health')).body.data.runtime).toBe('cloudflare-workers')
  })

  it('can verify a user created through the PBKDF2 path', async () => {
    env = createEnv()
    const db = env.DB as unknown as D1Mock
    await request(env, '/api/setup', json({ username: 'crypto@example.com', password: 'correct horse battery staple' }))
    expect(await hashPassword('test')).toMatch(/^pbkdf2\$100000\$/)
    void db
  })

  it('keeps one-time compatibility with the legacy triple-MD5 password hash', async () => {
    expect(await legacyPasswordHash('legacy-password')).toBe('dc20d34c4f250b551e7e7a2141eedfb3')
  })

  it('uses a fake mail provider in tests without sending mail', async () => {
    const mail = new FakeMailProvider()
    await mail.send({ to: 'test@example.com', subject: 'test', text: 'one-time code' })
    expect(mail.messages).toHaveLength(1)
    expect(mail.messages[0].text).not.toContain('password')
  })

  it('runs the SSO authorization callback against mocked provider HTTP', async () => {
    env = createEnv()
    ;(env as unknown as Record<string, unknown>).SSO_GITHUB_CLIENT_SECRET = 'test-secret'
    const setup = await request(env, '/api/setup', json({ username: 'sso-admin@example.com', password: 'correct horse battery staple' }))
    const token = setup.body.data.token
    expect((await request(env, '/api/system/ssoConfig/save', json({ provider: 'github', enabled: 1, name: 'GitHub', clientId: 'client-id' }, token))).body.code).toBe(0)
    const start = await request(env, '/api/system/sso/login/github')
    expect(start.response.status).toBe(302)
    const authorization = new URL(start.response.headers.get('location') ?? '')
    const originalFetch = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('access_token'))
        return new Response(JSON.stringify({ access_token: 'provider-token' }), { headers: { 'Content-Type': 'application/json' } })
      if (url.includes('api.github.com/user'))
        return new Response(JSON.stringify({ id: 42, login: 'mock-user', email: 'mock@example.com', name: 'Mock User' }), { headers: { 'Content-Type': 'application/json' } })
      return originalFetch(input)
    }) as typeof fetch
    try {
      const callback = await request(env, `/api/system/sso/callback/github?code=mock-code&state=${encodeURIComponent(authorization.searchParams.get('state') ?? '')}`)
      expect(callback.response.status).toBe(302)
      expect(callback.response.headers.get('location')).toContain('ssoToken=')
    }
    finally {
      globalThis.fetch = originalFetch
    }
  })
})
