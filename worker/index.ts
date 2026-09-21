import { Hono } from 'hono'
import type { Env } from './env'
import { api } from './routes/api'
import mcp from './routes/mcp'
import { R2StorageService, safeObjectKey } from './services/storage'
import { first } from './lib/db'

const app = new Hono<{ Bindings: Env }>()
app.route('/api', api)
app.route('/mcp', mcp)

async function dynamicResource(request: Request, env: Env): Promise<Response | null> {
  const url = new URL(request.url)
  if (url.pathname.startsWith('/uploads/')) {
    const key = decodeURIComponent(url.pathname.slice('/uploads/'.length))
    if (!safeObjectKey(key))
      return new Response(JSON.stringify({ code: 1202, msg: 'No data record found' }), { status: 404, headers: { 'Content-Type': 'application/json' } })
    const object = await new R2StorageService(env).get(key)
    if (!object)
      return null
    const headers = new Headers(); object.writeHttpMetadata(headers); headers.set('etag', object.httpEtag); headers.set('Cache-Control', 'public, max-age=31536000, immutable')
    return new Response(object.body, { headers })
  }
  if (url.pathname === '/custom/index.css' || url.pathname === '/custom/index.js') {
    const name = url.pathname.endsWith('.css') ? 'index.css' : 'index.js'
    const row = await first<{ config_value: string; updated_at: string }>(env, 'SELECT config_value, updated_at FROM system_settings WHERE config_name = ?', `custom_${name}`)
    if (!row)
      return null
    return new Response(row.config_value, { headers: { 'Content-Type': name.endsWith('.css') ? 'text/css; charset=utf-8' : 'application/javascript; charset=utf-8', 'Cache-Control': 'no-cache', 'ETag': `W/"${row.updated_at}"` } })
  }
  return null
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const dynamic = await dynamicResource(request, env)
    if (dynamic)
      return dynamic
    const pathname = new URL(request.url).pathname
    if (pathname.startsWith('/api/') || pathname === '/api' || pathname === '/mcp')
      return app.fetch(request, env, ctx)
    return env.ASSETS.fetch(request)
  },
}

export { app }
