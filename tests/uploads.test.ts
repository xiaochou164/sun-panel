import { describe, expect, it, vi } from 'vitest'
import type { Env } from '../worker/env'
import worker from '../worker/index'
import { uploadObjectKeys } from '../worker/services/storage'

class R2Mock {
  readonly objects = new Map<string, { body: ArrayBuffer; contentType?: string; etag: string }>()
  async get(key: string) {
    const value = this.objects.get(key)
    if (!value)
      return null
    return {
      body: value.body,
      httpEtag: value.etag,
      writeHttpMetadata(headers: Headers) {
        if (value.contentType)
          headers.set('Content-Type', value.contentType)
      },
    }
  }

  set(key: string, text: string, contentType?: string) {
    this.objects.set(key, { body: new TextEncoder().encode(text).buffer, contentType, etag: `"${key}"` })
  }
}

type AssetFetch = (request: Request) => Promise<Response> | Response

function createEnv(assetFetch?: AssetFetch) {
  return {
    UPLOADS: new R2Mock(),
    ASSETS: {
      fetch: assetFetch ?? (async () => new Response('<!DOCTYPE html><html></html>', { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } })),
    },
  } as unknown as Env
}

async function request(env: Env, path: string, init: RequestInit = {}) {
  const response = await worker.fetch(new Request(`https://panel.test${path}`, init), env, {} as ExecutionContext)
  return { response, text: await response.text() }
}

describe('legacy and bundled upload serving', () => {
  it('maps new, migrated and orphaned upload paths to safe R2 keys', () => {
    expect(uploadObjectKeys('users/2/2026-12-19/abcdef.png')).toEqual(['users/2/2026-12-19/abcdef.png'])
    expect(uploadObjectKeys('legacy/2025/09/16/a.png')).toEqual(['legacy/2025/09/16/a.png'])
    expect(uploadObjectKeys('2025/09/16/a.png')).toEqual(['legacy/2025/09/16/a.png', 'legacy/orphans/2025/09/16/a.png'])
    expect(uploadObjectKeys('panel-icons/real-2.svg')).toContain('legacy/orphans/panel-icons/real-2.svg')
    expect(uploadObjectKeys('panel-icons/../secret.svg')).toEqual([])
    expect(uploadObjectKeys('../../.env')).toEqual([])
    expect(uploadObjectKeys('')).toEqual([])
  })

  it('serves bundled /panel-icons assets for /uploads/panel-icons URLs', async () => {
    const assetFetch = vi.fn(async (request: Request) => {
      expect(new URL(request.url).pathname).toBe('/panel-icons/real-2.svg')
      return new Response('<svg xmlns="http://www.w3.org/2000/svg"></svg>', { headers: { 'Content-Type': 'image/svg+xml' } })
    })
    const env = createEnv(assetFetch)
    const { response, text } = await request(env, '/uploads/panel-icons/real-2.svg')
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/svg+xml')
    expect(response.headers.get('cache-control')).toContain('max-age')
    expect(text).toContain('<svg')
  })

  it('prefers a migrated R2 panel icon over the bundled asset', async () => {
    const assetFetch = vi.fn(async () => new Response('unused', { headers: { 'Content-Type': 'image/svg+xml' } }))
    const env = createEnv(assetFetch)
    ;(env.UPLOADS as unknown as R2Mock).set('legacy/orphans/panel-icons/real-2.svg', '<svg>migrated</svg>', 'image/svg+xml')
    const { response, text } = await request(env, '/uploads/panel-icons/real-2.svg')
    expect(response.status).toBe(200)
    expect(text).toBe('<svg>migrated</svg>')
    expect(assetFetch).not.toHaveBeenCalled()
  })

  it('serves migrated files from legacy/ and infers image content types', async () => {
    const env = createEnv()
    ;(env.UPLOADS as unknown as R2Mock).set('legacy/2025/09/16/abc.png', 'png-bytes')
    const { response, text } = await request(env, '/uploads/2025/09/16/abc.png')
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/png')
    expect(response.headers.get('cache-control')).toContain('immutable')
    expect(text).toBe('png-bytes')
  })

  it('returns 404 JSON for missing uploads instead of the SPA index.html fallback', async () => {
    const env = createEnv()
    const { response, text } = await request(env, '/uploads/users/2/2026-12-19/missing.svg')
    expect(response.status).toBe(404)
    expect(response.headers.get('content-type')).toContain('application/json')
    expect(JSON.parse(text)).toEqual({ code: 1202, msg: 'No data record found' })
  })

  it('returns 404 when a bundled icon does not exist and assets return HTML', async () => {
    const env = createEnv()
    const { response } = await request(env, '/uploads/panel-icons/not-bundled.svg')
    expect(response.status).toBe(404)
  })

  it('rejects traversal and malformed encoding', async () => {
    const env = createEnv()
    const traversal = await request(env, '/uploads/panel-icons/%2e%2e%2fsecret.svg')
    expect(traversal.response.status).toBe(404)
    const malformed = await request(env, '/uploads/%E0%A4%A')
    expect(malformed.response.status).toBe(404)
  })

  it('serves the same legacy resolution through the /api/uploads alias', async () => {
    const env = createEnv()
    ;(env.UPLOADS as unknown as R2Mock).set('legacy/2025/09/16/abc.png', 'png-bytes', 'image/png')
    const { response, text } = await request(env, '/api/uploads/legacy/2025/09/16/abc.png')
    expect(response.status).toBe(200)
    expect(text).toBe('png-bytes')
  })
})
