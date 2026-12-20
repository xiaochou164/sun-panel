import type { Env } from '../env'
import { R2StorageService, isSafePanelIconName, uploadObjectKeys } from '../services/storage'

const contentTypes: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
}

function notFoundUpload() {
  return new Response(JSON.stringify({ code: 1202, msg: 'No data record found' }), {
    status: 404,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

function contentTypeForKey(key: string) {
  const ext = key.split('.').pop()?.toLowerCase() ?? ''
  return contentTypes[ext] ?? 'application/octet-stream'
}

/**
 * Serve a file from /uploads/<key> (or /api/uploads/<key>).
 *
 * Resolution order:
 * 1. New owner-scoped uploads in R2.
 * 2. Legacy migrated files (legacy/<path> or legacy/orphans/<path>).
 * 3. Legacy shortcut icons bundled in the web assets at /panel-icons/<name>.
 *
 * Always returns a Response: missing files must be a real 404, never the SPA
 * index.html fallback.
 */
export async function uploadResponse(env: Env, key: string, method = 'GET'): Promise<Response> {
  const candidates = uploadObjectKeys(key)
  const storage = new R2StorageService(env)
  for (const candidate of candidates) {
    const object = await storage.get(candidate)
    if (!object)
      continue
    const headers = new Headers()
    object.writeHttpMetadata(headers)
    headers.set('etag', object.httpEtag)
    if (!headers.get('Content-Type') || headers.get('Content-Type') === 'application/octet-stream')
      headers.set('Content-Type', contentTypeForKey(candidate))
    headers.set('X-Content-Type-Options', 'nosniff')
    headers.set('Cache-Control', 'public, max-age=31536000, immutable')
    return new Response(method === 'HEAD' ? null : object.body, { headers })
  }

  if (key.startsWith('panel-icons/')) {
    const name = key.slice('panel-icons/'.length)
    if (isSafePanelIconName(name)) {
      const asset = await env.ASSETS.fetch(new Request(new URL(`/panel-icons/${name}`, 'https://assets.local'), { method: method === 'HEAD' ? 'HEAD' : 'GET' }))
      const type = asset.headers.get('Content-Type') ?? ''
      if (asset.ok && type.startsWith('image/')) {
        const headers = new Headers(asset.headers)
        headers.set('X-Content-Type-Options', 'nosniff')
        headers.set('Cache-Control', 'public, max-age=86400')
        return new Response(method === 'HEAD' ? null : asset.body, { status: 200, headers })
      }
    }
  }

  return notFoundUpload()
}

export function decodeUploadKey(pathname: string, prefix: '/uploads/' | '/api/uploads/') {
  try {
    return decodeURIComponent(pathname.slice(prefix.length))
  }
  catch {
    return null
  }
}
