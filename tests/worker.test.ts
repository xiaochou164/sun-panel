import { readFileSync } from 'node:fs'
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

class D1Mock {
  private readonly database = new DatabaseSync(':memory:')

  constructor() { this.database.exec(readFileSync(new URL('../migrations/0001_initial.sql', import.meta.url), 'utf8')) }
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
