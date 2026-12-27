import { Hono } from 'hono'
import type { Env } from './env'
import { api } from './routes/api'
import mcp from './routes/mcp'
import bookmarks from './routes/bookmarks'
import { first } from './lib/db'
import { decodeUploadKey, uploadResponse } from './lib/uploads'

const app = new Hono<{ Bindings: Env }>()
app.route('/api', api)
app.route('/api', bookmarks)
app.route('/mcp', mcp)

async function dynamicResource(request: Request, env: Env): Promise<Response | null> {
  const url = new URL(request.url)
  if (url.pathname.startsWith('/uploads/')) {
    const key = decodeUploadKey(url.pathname, '/uploads/')
    if (key === null)
      return new Response(JSON.stringify({ code: 1202, msg: 'No data record found' }), { status: 404, headers: { 'Content-Type': 'application/json' } })
    return uploadResponse(env, key, request.method)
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

function corsOrigin(request: Request) {
  const origin = request.headers.get('Origin') || ''
  const localDevOrigin = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
  if (origin === 'https://home.sundays.ink' || origin.startsWith('chrome-extension://') || localDevOrigin)
    return origin
  return ''
}

function withCors(response: Response, origin: string) {
  if (!origin)
    return response
  const headers = new Headers(response.headers)
  headers.set('Access-Control-Allow-Origin', origin)
  headers.set('Access-Control-Allow-Credentials', 'true')
  headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, token')
  headers.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS')
  headers.append('Vary', 'Origin')
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const origin = corsOrigin(request)
    if (request.method === 'OPTIONS' && origin)
      return withCors(new Response(null, { status: 204 }), origin)
    const dynamic = await dynamicResource(request, env)
    if (dynamic)
      return withCors(dynamic, origin)
    const pathname = new URL(request.url).pathname
    if (pathname.startsWith('/api/') || pathname === '/api' || pathname === '/mcp')
      return withCors(await app.fetch(request, env, ctx), origin)
    return env.ASSETS.fetch(request)
  },
}

export { app }
