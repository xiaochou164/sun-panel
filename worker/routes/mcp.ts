import { Hono } from 'hono'
import type { Context } from 'hono'
import type { Env, SessionUser } from '../env'
import { all, first, run } from '../lib/db'
import { sha256 } from '../lib/crypto'
import { failure, unauthorized } from '../lib/response'

const mcp = new Hono<{ Bindings: Env }>()

async function authenticate(c: Context<{ Bindings: Env }>): Promise<SessionUser | null> {
  const key = c.req.header('X-API-Key') || (c.req.header('Authorization')?.toLowerCase().startsWith('bearer ') ? c.req.header('Authorization')?.slice(7) : '')
  if (!key)
    return null
  const row = await first<Record<string, unknown>>(c.env, 'SELECT u.* FROM api_keys k JOIN users u ON u.id = k.user_id WHERE k.key_hash = ? AND k.enabled = 1 AND u.status = 1 AND u.deleted_at IS NULL', await sha256(key))
  if (!row)
    return null
  await run(c.env, 'UPDATE api_keys SET last_used_at = datetime(\'now\') WHERE key_hash = ?', await sha256(key))
  return { id: Number(row.id), username: String(row.username), name: String(row.name ?? ''), headImage: String(row.head_image ?? ''), status: Number(row.status ?? 1), role: Number(row.role ?? 2), mail: String(row.mail ?? ''), referralCode: String(row.referral_code ?? ''), sessionToken: '' }
}

function jsonRpc(id: unknown, result: unknown) { return new Response(JSON.stringify({ jsonrpc: '2.0', id, result }), { headers: { 'Content-Type': 'application/json' } }) }
function jsonRpcError(id: unknown, code: number, message: string) { return new Response(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }), { status: 200, headers: { 'Content-Type': 'application/json' } }) }

mcp.post('/', async (c) => {
  const user = await authenticate(c)
  if (!user)
    return unauthorized(c)
  const body = await c.req.json<{ jsonrpc?: string; id?: unknown; method?: string; params?: Record<string, unknown> }>().catch(() => null)
  if (!body?.method || body.jsonrpc !== '2.0')
    return jsonRpcError(body?.id ?? null, -32600, 'Invalid Request')
  if (body.method === 'initialize')
    return jsonRpc(body.id, { protocolVersion: '2024-11-05', serverInfo: { name: 'sun-panel', version: 'cloudflare' }, capabilities: { tools: {} } })
  if (body.method === 'notifications/initialized')
    return new Response(null, { status: 204 })
  if (body.method === 'tools/list') {
    return jsonRpc(body.id, {
      tools: [
        { name: 'list_icon_groups', description: 'List the authenticated user icon groups', inputSchema: { type: 'object', properties: {} } },
        { name: 'list_icons', description: 'List the authenticated user icons', inputSchema: { type: 'object', properties: { groupId: { type: 'number' } } } },
        { name: 'create_icon_group', description: 'Create an icon group for the authenticated user', inputSchema: { type: 'object', required: ['title'], properties: { title: { type: 'string' }, icon: { type: 'string' } } } },
      ],
    })
  }
  if (body.method !== 'tools/call')
    return jsonRpcError(body.id, -32601, 'Method not found')
  const name = String(body.params?.name ?? '')
  const args = (body.params?.arguments ?? {}) as Record<string, unknown>
  if (name === 'list_icon_groups') {
    const rows = await all(c.env, 'SELECT id, icon, title, description, sort FROM item_icon_groups WHERE user_id = ? AND deleted_at IS NULL ORDER BY sort, created_at', user.id)
    return jsonRpc(body.id, { content: [{ type: 'text', text: JSON.stringify(rows) }], structuredContent: { groups: rows } })
  }
  if (name === 'list_icons') {
    const groupId = Number(args.groupId)
    const rows = await all(c.env, 'SELECT id, title, url, lan_url AS lanUrl, description, open_method AS openMethod, sort, item_icon_group_id AS itemIconGroupId, icon_json AS icon FROM item_icons WHERE user_id = ? AND (? = 0 OR item_icon_group_id = ?) AND deleted_at IS NULL ORDER BY sort, created_at', user.id, groupId || 0, groupId || 0)
    return jsonRpc(body.id, { content: [{ type: 'text', text: JSON.stringify(rows) }], structuredContent: { icons: rows } })
  }
  if (name === 'create_icon_group') {
    const title = String(args.title ?? '').trim(); if (!title || title.length > 50)
      return jsonRpcError(body.id, -32602, 'title is required')
    const created = await c.env.DB.prepare('INSERT INTO item_icon_groups (title, icon, user_id) VALUES (?, ?, ?)').bind(title, String(args.icon ?? ''), user.id).run()
    return jsonRpc(body.id, { content: [{ type: 'text', text: JSON.stringify({ id: created.meta.last_row_id, title }) }] })
  }
  return jsonRpcError(body.id, -32602, 'Unknown tool')
})

mcp.onError((error, c) => { console.error(JSON.stringify({ event: 'mcp_error', message: error.message })); return failure(c, 1200) })

export default mcp
