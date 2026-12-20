import { Hono } from 'hono'
import type { Context } from 'hono'
import type { Env, SessionUser } from '../env'
import { all, first, run } from '../lib/db'
import { sha256 } from '../lib/crypto'
import { unauthorized } from '../lib/response'

const mcp = new Hono<{ Bindings: Env }>()

const toolDefinitions = [
  {
    name: 'list_icon_groups',
    description: 'List the authenticated user icon groups',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'list_icons',
    description: 'List the authenticated user icons',
    inputSchema: {
      type: 'object',
      properties: { groupId: { type: 'integer', minimum: 0, description: 'Optional icon group ID; 0 lists all groups' } },
      additionalProperties: false,
    },
  },
  {
    name: 'create_icon_group',
    description: 'Create an icon group for the authenticated user',
    inputSchema: {
      type: 'object',
      required: ['title'],
      properties: { title: { type: 'string', minLength: 1, maxLength: 50 }, icon: { type: 'string' }, groupType: { type: 'string', enum: ['website', 'webpage'] } },
      additionalProperties: false,
    },
  },
]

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
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value) }
function parseExtraLinks(value: unknown): Array<{ title: string; url: string }> {
  let parsed: unknown = value
  if (typeof value === 'string') {
    try { parsed = JSON.parse(value || '[]') }
    catch { return [] }
  }
  if (!Array.isArray(parsed))
    return []
  return parsed.flatMap((entry) => {
    if (!isRecord(entry))
      return []
    return [{ title: String(entry.title ?? ''), url: String(entry.url ?? '') }]
  })
}

mcp.post('/', async (c) => {
  const user = await authenticate(c)
  if (!user)
    return unauthorized(c)
  const body = await c.req.json<unknown>().catch(() => null)
  if (!isRecord(body) || typeof body.method !== 'string' || !body.method || body.jsonrpc !== '2.0')
    return jsonRpcError(isRecord(body) ? body.id ?? null : null, -32600, 'Invalid Request')
  if (body.params !== undefined && !isRecord(body.params))
    return jsonRpcError(body.id ?? null, -32602, 'params must be an object')
  if (body.method === 'initialize')
    return jsonRpc(body.id, { protocolVersion: '2024-11-05', serverInfo: { name: 'sun-panel', version: 'cloudflare' }, capabilities: { tools: {} } })
  if (body.method === 'notifications/initialized')
    return new Response(null, { status: 204 })
  if (body.method === 'ping')
    return jsonRpc(body.id, {})
  if (body.method === 'tools/list')
    return jsonRpc(body.id, { tools: toolDefinitions })
  if (body.method !== 'tools/call')
    return jsonRpcError(body.id, -32601, 'Method not found')
  const params = body.params as Record<string, unknown> | undefined
  if (!params || typeof params.name !== 'string' || !params.name)
    return jsonRpcError(body.id, -32602, 'name is required')
  const name = params.name
  const args = params.arguments === undefined ? {} : params.arguments
  if (!isRecord(args))
    return jsonRpcError(body.id, -32602, 'arguments must be an object')
  if (name === 'list_icon_groups') {
    const rows = await all(c.env, 'SELECT id, icon, title, description, group_type AS groupType, sort FROM item_icon_groups WHERE user_id = ? AND deleted_at IS NULL ORDER BY sort, created_at', user.id)
    return jsonRpc(body.id, { content: [{ type: 'text', text: JSON.stringify(rows) }], structuredContent: { groups: rows } })
  }
  if (name === 'list_icons') {
    const groupId = args.groupId === undefined ? 0 : args.groupId
    if (typeof groupId !== 'number' || !Number.isSafeInteger(groupId) || groupId < 0)
      return jsonRpcError(body.id, -32602, 'groupId must be a non-negative integer')
    const rows = await all<Record<string, unknown>>(c.env, 'SELECT id, title, url, lan_url AS lanUrl, description, open_method AS openMethod, sort, item_icon_group_id AS itemIconGroupId, icon_json AS icon, extra_links AS extraLinks, note, pinned FROM item_icons WHERE user_id = ? AND (? = 0 OR item_icon_group_id = ?) AND deleted_at IS NULL ORDER BY pinned DESC, sort, created_at', user.id, groupId, groupId)
    const icons = rows.map(row => ({
      id: row.id,
      title: row.title,
      url: row.url,
      lanUrl: row.lanUrl,
      description: row.description,
      openMethod: row.openMethod,
      sort: row.sort,
      itemIconGroupId: row.itemIconGroupId,
      icon: row.icon,
      extraLinks: parseExtraLinks(row.extraLinks),
      note: String(row.note ?? ''),
      pinned: Boolean(Number(row.pinned ?? 0)),
    }))
    return jsonRpc(body.id, { content: [{ type: 'text', text: JSON.stringify(icons) }], structuredContent: { icons } })
  }
  if (name === 'create_icon_group') {
    if (typeof args.title !== 'string' || typeof args.icon !== 'undefined' && typeof args.icon !== 'string')
      return jsonRpcError(body.id, -32602, 'title and icon must be strings')
    if (typeof args.groupType !== 'undefined' && args.groupType !== 'website' && args.groupType !== 'webpage')
      return jsonRpcError(body.id, -32602, 'groupType must be website or webpage')
    const title = args.title.trim()
    if (!title || title.length > 50)
      return jsonRpcError(body.id, -32602, 'title must be between 1 and 50 characters')
    const groupType = args.groupType ?? 'website'
    const created = await c.env.DB.prepare('INSERT INTO item_icon_groups (title, icon, group_type, user_id) VALUES (?, ?, ?, ?)').bind(title, args.icon ?? '', groupType, user.id).run()
    return jsonRpc(body.id, { content: [{ type: 'text', text: JSON.stringify({ id: created.meta.last_row_id, title, groupType }) }] })
  }
  return jsonRpcError(body.id, -32602, 'Unknown tool')
})

mcp.onError((error) => { console.error(JSON.stringify({ event: 'mcp_error', message: error.message })); return jsonRpcError(null, -32603, 'Internal error') })

export default mcp
