import { Hono } from 'hono'
import type { Env, SessionUser } from '../env'
import { envNumber } from '../env'
import { all, countUsers, first, mapUser, run } from '../lib/db'
import { hashPassword, secureToken, sha256, verifyPassword } from '../lib/crypto'
import { badRequest, failure, forbidden, notFound, safeError, success, unauthorized } from '../lib/response'
import type { requireUser } from '../services/auth'
import { checkBootstrap, createSession, currentUserOrFailure, deleteSession, ensureFirstAdmin, isUser, login, optionalUser, publicUser, readToken, requireAdmin } from '../services/auth'
import { createMailProvider } from '../services/mail'
import { R2StorageService, fileUrl } from '../services/storage'
import { decodeUploadKey, uploadResponse } from '../lib/uploads'

export interface ApiVariables { user: SessionUser; visitMode: number }
export const api = new Hono<{ Bindings: Env; Variables: ApiVariables }>()

async function jsonBody<T>(c: { req: { json: <T>() => Promise<T> } }): Promise<T | null> {
  try { return await c.req.json<T>() }
  catch { return null }
}

interface StoredExtraLink { title: string; url: string }

function parseExtraLinks(value: unknown): StoredExtraLink[] {
  let parsed: unknown = value
  if (typeof value === 'string') {
    try { parsed = JSON.parse(value || '[]') }
    catch { return [] }
  }
  if (!Array.isArray(parsed))
    return []
  const links: StoredExtraLink[] = []
  for (const entry of parsed) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry))
      continue
    const link = entry as Record<string, unknown>
    links.push({ title: String(link.title ?? ''), url: String(link.url ?? '') })
  }
  return links
}

function iconFromRow(row: Record<string, unknown>) {
  let icon: unknown = {}
  try { icon = JSON.parse(String(row.icon_json || '{}')) }
  catch { /* tolerate legacy corruption */ }
  return {
    id: Number(row.id),
    createTime: row.created_at,
    updateTime: row.updated_at,
    icon,
    title: String(row.title ?? ''),
    url: String(row.url ?? ''),
    lanUrl: String(row.lan_url ?? ''),
    description: String(row.description ?? ''),
    openMethod: Number(row.open_method ?? 1),
    sort: Number(row.sort ?? 0),
    itemIconGroupId: Number(row.item_icon_group_id),
    userId: Number(row.user_id),
    extraLinks: parseExtraLinks(row.extra_links),
    note: String(row.note ?? ''),
    pinned: Boolean(Number(row.pinned ?? 0)),
  }
}

function groupFromRow(row: Record<string, unknown>) {
  return { id: Number(row.id), createTime: row.created_at, updateTime: row.updated_at, icon: String(row.icon ?? ''), title: String(row.title ?? ''), description: String(row.description ?? ''), groupType: row.group_type === 'webpage' ? 'webpage' : 'website', sort: Number(row.sort ?? 0), userId: Number(row.user_id) }
}

const GROUP_TYPES = ['website', 'webpage'] as const
type GroupType = typeof GROUP_TYPES[number]

function isGroupType(value: unknown): value is GroupType {
  return typeof value === 'string' && (GROUP_TYPES as readonly string[]).includes(value)
}

function normalizeUrlForValidation(raw: string) {
  // Browsers strip surrounding whitespace and embedded ASCII control characters before parsing a URL.
  let value = ''
  for (const char of raw.trim()) {
    const code = char.charCodeAt(0)
    if (code >= 0x20 && code !== 0x7F)
      value += char
  }
  return value
}

function isSafeMainUrl(raw: string) {
  const value = normalizeUrlForValidation(raw)
  if (!value)
    return true
  if (!/^[a-z][a-z0-9+.-]*:/i.test(value))
    return true // relative URLs without an explicit scheme remain supported
  try {
    const url = new URL(value)
    return (url.protocol === 'http:' || url.protocol === 'https:') && Boolean(url.hostname)
  }
  catch { return false }
}

function isSafeExtraLinkUrl(raw: string) {
  const trimmed = raw.trim()
  if (trimmed.length > 1000)
    return false
  const value = normalizeUrlForValidation(trimmed)
  if (!value)
    return false
  if (value.startsWith('/'))
    return !value.startsWith('//') && !value.startsWith('/\\')
  try {
    const url = new URL(value)
    return (url.protocol === 'http:' || url.protocol === 'https:') && Boolean(url.hostname)
  }
  catch { return false }
}

function validateExtraLinks(value: unknown): { value: StoredExtraLink[] } | { error: string } {
  if (!Array.isArray(value))
    return { error: 'extraLinks must be an array' }
  if (value.length > 20)
    return { error: 'extraLinks must contain at most 20 links' }
  const links: StoredExtraLink[] = []
  for (const entry of value) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry))
      return { error: 'each extra link must be an object' }
    const link = entry as Record<string, unknown>
    if (typeof link.title !== 'string' || typeof link.url !== 'string')
      return { error: 'each extra link requires string title and url' }
    if (link.title.length > 60)
      return { error: 'extra link title must be at most 60 characters' }
    if (!isSafeExtraLinkUrl(link.url))
      return { error: 'extra link url must be an http(s) URL or root-relative path' }
    links.push({ title: link.title, url: link.url.trim() })
  }
  return { value: links }
}

function coercePinned(value: unknown): boolean | null {
  if (typeof value === 'boolean')
    return value
  if (typeof value === 'number')
    return value === 0 ? false : value === 1 ? true : null
  if (value === 'true' || value === '1')
    return true
  if (value === 'false' || value === '0')
    return false
  return null
}

async function groupBelongsToUser(env: Env, groupId: number, userId: number) {
  return Boolean(await first(env, 'SELECT id FROM item_icon_groups WHERE id = ? AND user_id = ? AND deleted_at IS NULL', groupId, userId))
}

async function apiKeyUser(env: Env, key: string): Promise<SessionUser | null> {
  if (!key)
    return null
  const row = await first<Record<string, unknown>>(env, 'SELECT u.*, k.id AS api_key_id FROM api_keys k JOIN users u ON u.id = k.user_id WHERE k.key_hash = ? AND k.enabled = 1 AND u.status = 1 AND u.deleted_at IS NULL', await sha256(key))
  if (!row)
    return null
  await run(env, 'UPDATE api_keys SET last_used_at = datetime(\'now\') WHERE id = ?', row.api_key_id)
  return { ...mapUser(row), sessionToken: '' }
}

async function openApiUser(c: Parameters<typeof requireUser>[0]) {
  const key = c.req.header('X-API-Key') || (c.req.header('Authorization')?.toLowerCase().startsWith('bearer ') ? c.req.header('Authorization')?.slice(7) : '')
  const byKey = await apiKeyUser(c.env, key ?? '')
  if (byKey)
    return byKey
  const bySession = await optionalUser(c)
  return bySession
}

const loginAttempts = new Map<string, { count: number; resetAt: number }>()

api.use('*', async (c, next) => {
  if (c.req.method === 'OPTIONS')
    return next()
  const origin = c.req.header('Origin')
  const localDevOrigin = origin ? /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) : false
  const trustedOrigin = !origin
    || origin === new URL(c.req.url).origin
    || origin === 'https://home.sundays.ink'
    || origin.startsWith('chrome-extension://')
    || localDevOrigin
  if (!trustedOrigin)
    return failure(c, 1005, 'Cross-origin request denied')
  await next()
})

api.get('/health', c => success(c, { status: 'ok', runtime: 'cloudflare-workers', capabilities: { hostMonitor: false, d1: true, r2: true, staticAssets: true } }))

api.get('/setup/status', async c => success(c, { needsSetup: await countUsers(c.env) === 0, allowRegistration: c.env.ALLOW_REGISTRATION === 'true' }))

api.post('/setup', async (c) => {
  const bootstrapFailure = await checkBootstrap(c)
  if (bootstrapFailure)
    return bootstrapFailure
  const body = await jsonBody<{ username?: string; password?: string; name?: string }>(c)
  if (!body?.username || !body.password)
    return badRequest(c, 'username and password are required')
  const result = await ensureFirstAdmin(c.env, body.username, body.password, body.name)
  if (!isUser(result))
    return failure(c, result.code)
  const token = await createSession(c.env, result)
  return success(c, { ...result, token })
})

function sixDigitCode() {
  const bytes = new Uint32Array(1)
  crypto.getRandomValues(bytes)
  return String(bytes[0] % 1_000_000).padStart(6, '0')
}

async function issueVerification(c: Parameters<typeof currentUserOrFailure>[0], target: string, purpose: string) {
  const recent = await first<{ count: number }>(c.env, 'SELECT COUNT(*) AS count FROM verification_codes WHERE target = ? AND purpose = ? AND created_at > datetime(\'now\', \'-10 minutes\')', target, purpose)
  if (Number(recent?.count ?? 0) >= 3)
    return null
  const code = sixDigitCode()
  await run(c.env, 'INSERT INTO verification_codes (target, purpose, code_hash, expires_at) VALUES (?, ?, ?, ?)', target, purpose, await sha256(code), new Date(Date.now() + 10 * 60_000).toISOString())
  return code
}

async function consumeVerification(c: Parameters<typeof currentUserOrFailure>[0], target: string, purpose: string, code: string) {
  const row = await first<{ id: number; code_hash: string }>(c.env, 'SELECT id, code_hash FROM verification_codes WHERE target = ? AND purpose = ? AND expires_at > ? AND consumed_at IS NULL ORDER BY id DESC LIMIT 1', target, purpose, new Date().toISOString())
  if (!row || row.code_hash !== await sha256(code))
    return false
  await run(c.env, 'UPDATE verification_codes SET consumed_at = datetime(\'now\') WHERE id = ?', row.id)
  return true
}

api.post('/register/sendRegisterVcode', async (c) => {
  if (c.env.ALLOW_REGISTRATION !== 'true')
    return forbidden(c)
  const body = await jsonBody<{ email?: string }>(c)
  if (!body?.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email))
    return badRequest(c)
  const code = await issueVerification(c, body.email.toLowerCase(), 'register')
  if (!code)
    return failure(c, -1, 'Too many verification requests')
  try {
    await createMailProvider(c.env).send({ to: body.email, subject: 'Sun-Panel registration code', text: `Your verification code is ${code}. It expires in 10 minutes.` })
  }
  catch { return failure(c, -1, 'Mail provider is not configured') }
  return success(c)
})

api.post('/register/commit', async (c) => {
  if (c.env.ALLOW_REGISTRATION !== 'true')
    return forbidden(c)
  const body = await jsonBody<{ email?: string; username?: string; password?: string; emailVCode?: string }>(c)
  if (!body?.email || !body.emailVCode || !body.password || body.password.length < 8)
    return badRequest(c)
  if (!await consumeVerification(c, body.email.toLowerCase(), 'register', body.emailVCode))
    return failure(c, -1, 'Verification code is invalid or expired')
  const username = String(body.username || body.email).trim()
  if (await first(c.env, 'SELECT id FROM users WHERE username = ?', username))
    return failure(c, 1006, 'Username already exists')
  const created = await c.env.DB.prepare('INSERT INTO users (username, password_hash, name, mail, status, role) VALUES (?, ?, ?, ?, 1, 2)').bind(username, await hashPassword(body.password), username.slice(0, 20), body.email.slice(0, 50)).run()
  return success(c, { userId: Number(created.meta.last_row_id) })
})

api.post('/login/sendResetPasswordVCode', async (c) => {
  const body = await jsonBody<{ email?: string }>(c)
  if (!body?.email)
    return badRequest(c)
  const code = await issueVerification(c, body.email.toLowerCase(), 'reset-password')
  if (!code)
    return failure(c, -1, 'Too many verification requests')
  try { await createMailProvider(c.env).send({ to: body.email, subject: 'Sun-Panel password reset code', text: `Your password reset code is ${code}. It expires in 10 minutes.` }) }
  catch { return failure(c, -1, 'Mail provider is not configured') }
  return success(c)
})

api.post('/login/resetPasswordByVCode', async (c) => {
  const body = await jsonBody<{ email?: string; emailVCode?: string; password?: string }>(c)
  if (!body?.email || !body.emailVCode || !body.password || body.password.length < 8)
    return badRequest(c)
  if (!await consumeVerification(c, body.email.toLowerCase(), 'reset-password', body.emailVCode))
    return failure(c, -1, 'Verification code is invalid or expired')
  const user = await first<{ id: number }>(c.env, 'SELECT id FROM users WHERE lower(mail) = lower(?) AND deleted_at IS NULL', body.email)
  if (!user)
    return failure(c, 1006)
  await run(c.env, 'UPDATE users SET password_hash = ?, updated_at = datetime(\'now\') WHERE id = ?', await hashPassword(body.password), user.id)
  await run(c.env, 'DELETE FROM sessions WHERE user_id = ?', user.id)
  return success(c)
})

api.post('/login', async (c) => {
  const ip = c.req.header('CF-Connecting-IP') || 'unknown'
  const attempt = loginAttempts.get(ip)
  if (attempt && attempt.resetAt > Date.now() && attempt.count >= 10)
    return failure(c, 1003)
  const body = await jsonBody<{ username?: string; password?: string }>(c)
  if (!body?.username || !body.password)
    return badRequest(c)
  const result = await login(c.env, body.username, body.password)
  if ('code' in result) {
    const current = loginAttempts.get(ip)
    const next = current && current.resetAt > Date.now() ? { count: current.count + 1, resetAt: current.resetAt } : { count: 1, resetAt: Date.now() + 60_000 }
    loginAttempts.set(ip, next)
    return failure(c, result.code)
  }
  loginAttempts.delete(ip)
  return success(c, { ...result.user, token: result.token })
})

api.post('/logout', async (c) => {
  const token = readToken(c)
  if (token)
    await deleteSession(c.env, token)
  return success(c)
})

api.post('/user/getInfo', async (c) => {
  const result = await currentUserOrFailure(c)
  if (result.response)
    return result.response
  const user = result.user
  return success(c, { userId: user.id, id: user.id, headImage: user.headImage, name: user.name, role: user.role })
})

api.post('/user/getAuthInfo', async (c) => {
  const result = await publicUser(c)
  if (result instanceof Response)
    return result
  return success(c, { user: result.user, visitMode: result.visitMode })
})

api.post('/user/updateInfo', async (c) => {
  const result = await currentUserOrFailure(c)
  if (result.response)
    return result.response
  const body = await jsonBody<{ name?: string; headImage?: string }>(c)
  if (!body || typeof body.name !== 'string' || body.name.trim().length < 3 || body.name.trim().length > 20)
    return badRequest(c, 'name must be between 3 and 20 characters')
  await run(c.env, 'UPDATE users SET name = ?, head_image = ?, updated_at = datetime(\'now\') WHERE id = ?', body.name.trim(), String(body.headImage ?? '').slice(0, 200), result.user.id)
  return success(c)
})

api.post('/user/updatePassword', async (c) => {
  const result = await currentUserOrFailure(c)
  if (result.response)
    return result.response
  const body = await jsonBody<{ oldPassword?: string; newPassword?: string }>(c)
  if (!body?.oldPassword || !body.newPassword || body.newPassword.length < 8)
    return badRequest(c, 'new password must be at least 8 characters')
  const row = await first<{ password_hash: string }>(c.env, 'SELECT password_hash FROM users WHERE id = ?', result.user.id)
  if (!row || !(await verifyPassword(body.oldPassword, row.password_hash)).valid)
    return failure(c, 1007)
  await run(c.env, 'UPDATE users SET password_hash = ?, updated_at = datetime(\'now\') WHERE id = ?', await hashPassword(body.newPassword), result.user.id)
  await run(c.env, 'DELETE FROM sessions WHERE user_id = ?', result.user.id)
  return success(c)
})

api.post('/user/getReferralCode', async (c) => {
  const result = await currentUserOrFailure(c)
  if (result.response)
    return result.response
  const existing = await first<{ referral_code: string }>(c.env, 'SELECT referral_code FROM users WHERE id = ?', result.user.id)
  if (existing?.referral_code)
    return success(c, { referralCode: existing.referral_code })
  const referralCode = (await secureToken(6)).replace(/[^A-Za-z0-9]/g, '').slice(0, 8).padEnd(8, '0')
  await run(c.env, 'UPDATE users SET referral_code = ? WHERE id = ?', referralCode, result.user.id)
  return success(c, { referralCode })
})

api.post('/panel/users/create', async (c) => {
  const result = await requireAdmin(c)
  if (result instanceof Response)
    return result
  const body = await jsonBody<{ username?: string; password?: string; name?: string; headImage?: string; role?: number; status?: number; mail?: string }>(c)
  if (!body?.username || !body.password || body.username.trim().length < 3 || body.username.trim().length > 80 || body.password.length < 8)
    return badRequest(c)
  if (await first(c.env, 'SELECT id FROM users WHERE username = ?', body.username.trim()))
    return failure(c, 1006)
  try {
    const created = await c.env.DB.prepare('INSERT INTO users (username, password_hash, name, head_image, status, role, mail) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(body.username.trim(), await hashPassword(body.password), String(body.name ?? body.username).slice(0, 20), String(body.headImage ?? '').slice(0, 200), body.status === 2 ? 2 : 1, body.role === 1 ? 1 : 2, String(body.mail ?? '').slice(0, 50)).run()
    return success(c, { userId: Number(created.meta.last_row_id) })
  }
  catch { return failure(c, 1200, 'Unable to create user') }
})

api.post('/panel/users/update', async (c) => {
  const result = await requireAdmin(c)
  if (result instanceof Response)
    return result
  const body = await jsonBody<{ id?: number; username?: string; password?: string; name?: string; mail?: string; role?: number; status?: number }>(c)
  if (!body?.id || !body.username)
    return badRequest(c)
  if (!await first(c.env, 'SELECT id FROM users WHERE id = ?', body.id))
    return notFound(c)
  if (await first(c.env, 'SELECT id FROM users WHERE username = ? AND id != ?', body.username.trim(), body.id))
    return failure(c, 1006)
  const password = body.password && body.password !== '-' ? await hashPassword(body.password) : null
  await run(c.env, 'UPDATE users SET username = ?, name = ?, mail = ?, role = ?, status = ?, password_hash = COALESCE(?, password_hash), updated_at = datetime(\'now\') WHERE id = ?', body.username.trim(), String(body.name ?? '').slice(0, 20), String(body.mail ?? '').slice(0, 50), body.role === 1 ? 1 : 2, body.status === 2 ? 2 : 1, password, body.id)
  if (password)
    await run(c.env, 'DELETE FROM sessions WHERE user_id = ?', body.id)
  return success(c, { ...body, password: undefined })
})

api.post('/panel/users/getList', async (c) => {
  const result = await requireAdmin(c)
  if (result instanceof Response)
    return result
  const body = await jsonBody<{ limit?: number; page?: number; keyword?: string }>(c)
  const limit = Math.min(100, Math.max(1, Number(body?.limit ?? 20)))
  const page = Math.max(1, Number(body?.page ?? 1))
  const keyword = String(body?.keyword ?? '').trim()
  const rows = keyword
    ? await all<Record<string, unknown>>(c.env, 'SELECT id, created_at, updated_at, username, name, head_image, status, role, mail, referral_code FROM users WHERE deleted_at IS NULL AND (name LIKE ? OR username LIKE ?) ORDER BY id LIMIT ? OFFSET ?', `%${keyword}%`, `%${keyword}%`, limit, (page - 1) * limit)
    : await all<Record<string, unknown>>(c.env, 'SELECT id, created_at, updated_at, username, name, head_image, status, role, mail, referral_code FROM users WHERE deleted_at IS NULL ORDER BY id LIMIT ? OFFSET ?', limit, (page - 1) * limit)
  const count = keyword ? await first<{ count: number }>(c.env, 'SELECT COUNT(*) AS count FROM users WHERE deleted_at IS NULL AND (name LIKE ? OR username LIKE ?)', `%${keyword}%`, `%${keyword}%`) : await first<{ count: number }>(c.env, 'SELECT COUNT(*) AS count FROM users WHERE deleted_at IS NULL')
  return success(c, { list: rows, count: Number(count?.count ?? 0) })
})

api.post('/panel/users/deletes', async (c) => {
  const result = await requireAdmin(c)
  if (result instanceof Response)
    return result
  const body = await jsonBody<{ userIds?: number[] }>(c)
  const ids = [...new Set(body?.userIds?.filter(Number.isInteger) ?? [])]
  if (!ids.length || ids.includes(result.id))
    return badRequest(c, 'cannot delete the current administrator')
  const adminCount = await first<{ count: number }>(c.env, 'SELECT COUNT(*) AS count FROM users WHERE role = 1 AND status = 1 AND deleted_at IS NULL')
  const targetedAdmins = await first<{ count: number }>(c.env, `SELECT COUNT(*) AS count FROM users WHERE role = 1 AND status = 1 AND id IN (${ids.map(() => '?').join(',')})`, ...ids)
  if (Number(adminCount?.count ?? 0) - Number(targetedAdmins?.count ?? 0) < 1)
    return failure(c, 1201)
  for (const id of ids)
    await run(c.env, 'DELETE FROM users WHERE id = ?', id)
  return success(c)
})

api.post('/panel/users/getPublicVisitUser', async (c) => {
  const result = await requireAdmin(c)
  if (result instanceof Response)
    return result
  const setting = await first<{ config_value: string }>(c.env, 'SELECT config_value FROM system_settings WHERE config_name = ?', 'panel_public_user_id')
  const user = setting?.config_value ? await first<Record<string, unknown>>(c.env, 'SELECT * FROM users WHERE id = ? AND deleted_at IS NULL', Number(setting.config_value)) : null
  return user ? success(c, mapUser(user)) : notFound(c)
})

api.post('/panel/users/setPublicVisitUser', async (c) => {
  const result = await requireAdmin(c)
  if (result instanceof Response)
    return result
  const body = await jsonBody<{ userId?: number | null }>(c)
  if (body?.userId != null && !await first(c.env, 'SELECT id FROM users WHERE id = ? AND status = 1 AND deleted_at IS NULL', body.userId))
    return notFound(c)
  await run(c.env, `INSERT INTO system_settings (config_name, config_value) VALUES ('panel_public_user_id', ?)
    ON CONFLICT(config_name) DO UPDATE SET config_value = excluded.config_value, updated_at = datetime('now')`, body?.userId == null ? '' : String(body.userId))
  return success(c)
})

api.post('/panel/itemIconGroup/getList', async (c) => {
  const result = await publicUser(c)
  if (result instanceof Response)
    return result
  let groups = await all<Record<string, unknown>>(c.env, 'SELECT * FROM item_icon_groups WHERE user_id = ? AND deleted_at IS NULL ORDER BY sort, created_at', result.user.id)
  if (groups.length === 0) {
    const created = await c.env.DB.prepare('INSERT INTO item_icon_groups (icon, title, user_id) VALUES (?, ?, ?)').bind('material-symbols:ad-group-outline', 'APP', result.user.id).run()
    await run(c.env, 'UPDATE item_icons SET item_icon_group_id = ? WHERE user_id = ? AND (item_icon_group_id IS NULL OR item_icon_group_id = 0)', created.meta.last_row_id, result.user.id)
    groups = await all<Record<string, unknown>>(c.env, 'SELECT * FROM item_icon_groups WHERE user_id = ? AND deleted_at IS NULL ORDER BY sort, created_at', result.user.id)
  }
  const list = groups.map(groupFromRow)
  return success(c, { list, count: list.length })
})

api.post('/panel/itemIconGroup/edit', async (c) => {
  const result = await currentUserOrFailure(c)
  if (result.response)
    return result.response
  const body = await jsonBody<{ id?: number; icon?: string; title?: string; description?: string; groupType?: unknown; sort?: number }>(c)
  if (!body || typeof body.title !== 'string' || body.title.length > 50)
    return badRequest(c)
  if (body.groupType !== undefined && !isGroupType(body.groupType))
    return badRequest(c, 'groupType must be website or webpage')
  if (body.id) {
    if (!await groupBelongsToUser(c.env, body.id, result.user.id))
      return forbidden(c)
    await run(c.env, 'UPDATE item_icon_groups SET icon = ?, title = ?, description = ?, group_type = COALESCE(?, group_type), sort = COALESCE(?, sort), updated_at = datetime(\'now\') WHERE id = ? AND user_id = ?', String(body.icon ?? ''), body.title, String(body.description ?? '').slice(0, 1000), body.groupType ?? null, body.sort ?? null, body.id, result.user.id)
    const row = await first<Record<string, unknown>>(c.env, 'SELECT * FROM item_icon_groups WHERE id = ?', body.id)
    return success(c, row ? groupFromRow(row) : undefined)
  }
  const created = await c.env.DB.prepare('INSERT INTO item_icon_groups (icon, title, description, group_type, sort, user_id) VALUES (?, ?, ?, ?, ?, ?)').bind(String(body.icon ?? ''), body.title, String(body.description ?? '').slice(0, 1000), body.groupType ?? 'website', body.sort ?? 0, result.user.id).run()
  const row = await first<Record<string, unknown>>(c.env, 'SELECT * FROM item_icon_groups WHERE id = ?', created.meta.last_row_id)
  return success(c, row ? groupFromRow(row) : undefined)
})

api.post('/panel/itemIconGroup/deletes', async (c) => {
  const result = await currentUserOrFailure(c)
  if (result.response)
    return result.response
  const body = await jsonBody<{ ids?: number[] }>(c)
  const ids = body?.ids?.filter(Number.isInteger) ?? []
  const row = await first<{ count: number }>(c.env, 'SELECT COUNT(*) AS count FROM item_icon_groups WHERE user_id = ? AND deleted_at IS NULL', result.user.id)
  if (ids.length >= Number(row?.count ?? 0))
    return failure(c, 1201)
  for (const id of ids) await run(c.env, 'DELETE FROM item_icon_groups WHERE id = ? AND user_id = ?', id, result.user.id)
  return success(c)
})

api.post('/panel/itemIconGroup/saveSort', async (c) => {
  const result = await currentUserOrFailure(c)
  if (result.response)
    return result.response
  const body = await jsonBody<{ sortItems?: Array<{ id: number; sort: number }> }>(c)
  for (const item of body?.sortItems ?? []) {
    if (Number.isInteger(item.id) && Number.isInteger(item.sort))
      await run(c.env, 'UPDATE item_icon_groups SET sort = ?, updated_at = datetime(\'now\') WHERE id = ? AND user_id = ?', item.sort, item.id, result.user.id)
  }
  return success(c)
})

api.post('/panel/itemIcon/getListByGroupId', async (c) => {
  const result = await publicUser(c)
  if (result instanceof Response)
    return result
  const body = await jsonBody<{ itemIconGroupId?: number }>(c)
  if (!body || !Number.isInteger(body.itemIconGroupId))
    return badRequest(c)
  const rows = await all<Record<string, unknown>>(c.env, 'SELECT * FROM item_icons WHERE item_icon_group_id = ? AND user_id = ? AND deleted_at IS NULL ORDER BY pinned DESC, sort, created_at', body.itemIconGroupId, result.user.id)
  return success(c, { list: rows.map(iconFromRow), count: 0 })
})

type SaveIconResult = { row: Record<string, unknown> } | { error: string }

async function saveIcon(c: Parameters<typeof currentUserOrFailure>[0], body: Record<string, unknown>, user: SessionUser): Promise<SaveIconResult> {
  const groupId = Number(body.itemIconGroupId)
  if (!Number.isInteger(groupId) || groupId <= 0 || !await groupBelongsToUser(c.env, groupId, user.id))
    return { error: 'invalid group or icon' }
  const iconJson = JSON.stringify(body.icon && typeof body.icon === 'object' ? body.icon : {})
  const title = String(body.title ?? '')
  const url = String(body.url ?? '')
  const lanUrl = String(body.lanUrl ?? '')
  if (iconJson.length > 1000 || title.length > 50 || url.length > 1000)
    return { error: 'invalid group or icon' }
  if (!isSafeMainUrl(url) || !isSafeMainUrl(lanUrl))
    return { error: 'main url and lanUrl must use http(s) or a relative path' }

  const existingRow = Number(body.id)
    ? await first<Record<string, unknown>>(c.env, 'SELECT * FROM item_icons WHERE id = ? AND user_id = ?', Number(body.id), user.id)
    : null
  if (Number(body.id) && !existingRow)
    return { error: 'invalid group or icon' }

  // New fields are optional on updates: omitted fields keep their stored values, including legacy raw data.
  let extraLinksJson: string
  if (body.extraLinks !== undefined) {
    const links = validateExtraLinks(body.extraLinks)
    if ('error' in links)
      return { error: links.error }
    extraLinksJson = JSON.stringify(links.value)
  }
  else {
    extraLinksJson = existingRow ? String(existingRow.extra_links ?? '[]') : '[]'
  }

  let note: string
  if (body.note !== undefined) {
    if (typeof body.note !== 'string' || body.note.length > 4000)
      return { error: 'note must be a string of at most 4000 characters' }
    note = body.note
  }
  else {
    note = existingRow ? String(existingRow.note ?? '') : ''
  }

  let pinnedValue: boolean
  if (body.pinned !== undefined) {
    const coerced = coercePinned(body.pinned)
    if (coerced === null)
      return { error: 'pinned must be a boolean' }
    pinnedValue = coerced
  }
  else {
    pinnedValue = existingRow ? Boolean(Number(existingRow.pinned ?? 0)) : false
  }
  const pinned = pinnedValue ? 1 : 0

  const description = String(body.description ?? '').slice(0, 1000)
  const openMethod = Number(body.openMethod ?? 1)
  const sort = Number(body.sort ?? 9999)
  if (existingRow) {
    await run(c.env, 'UPDATE item_icons SET icon_json = ?, title = ?, url = ?, lan_url = ?, description = ?, open_method = ?, sort = ?, item_icon_group_id = ?, extra_links = ?, note = ?, pinned = ?, updated_at = datetime(\'now\') WHERE id = ? AND user_id = ?', iconJson, title, url, lanUrl, description, openMethod, sort, groupId, extraLinksJson, note, pinned, Number(body.id), user.id)
    return { row: (await first<Record<string, unknown>>(c.env, 'SELECT * FROM item_icons WHERE id = ?', Number(body.id))) as Record<string, unknown> }
  }
  const created = await c.env.DB.prepare('INSERT INTO item_icons (icon_json, title, url, lan_url, description, open_method, sort, item_icon_group_id, user_id, extra_links, note, pinned) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(iconJson, title, url, lanUrl, description, openMethod, sort, groupId, user.id, extraLinksJson, note, pinned).run()
  return { row: (await first<Record<string, unknown>>(c.env, 'SELECT * FROM item_icons WHERE id = ?', created.meta.last_row_id)) as Record<string, unknown> }
}

api.post('/panel/itemIcon/edit', async (c) => {
  const result = await currentUserOrFailure(c)
  if (result.response)
    return result.response
  const body = await jsonBody<Record<string, unknown>>(c)
  if (!body)
    return badRequest(c)
  const saved = await saveIcon(c, body, result.user)
  return 'error' in saved ? badRequest(c, saved.error) : success(c, iconFromRow(saved.row))
})

api.post('/panel/itemIcon/addMultiple', async (c) => {
  const result = await currentUserOrFailure(c)
  if (result.response)
    return result.response
  const body = await jsonBody<Record<string, unknown>[]>(c)
  if (!Array.isArray(body) || body.length > 100)
    return badRequest(c)
  const saved = []
  for (const item of body) {
    if (!item || typeof item !== 'object' || Array.isArray(item))
      return badRequest(c, 'invalid group or icon')
    const outcome = await saveIcon(c, item, result.user)
    if ('error' in outcome)
      return badRequest(c, outcome.error)
    saved.push(iconFromRow(outcome.row))
  }
  return success(c, saved)
})

api.post('/panel/itemIcon/deletes', async (c) => {
  const result = await currentUserOrFailure(c)
  if (result.response)
    return result.response
  const body = await jsonBody<{ ids?: number[] }>(c)
  for (const id of body?.ids ?? []) {
    if (Number.isInteger(id))
      await run(c.env, 'DELETE FROM item_icons WHERE id = ? AND user_id = ?', id, result.user.id)
  }
  return success(c)
})

api.post('/panel/itemIcon/saveSort', async (c) => {
  const result = await currentUserOrFailure(c)
  if (result.response)
    return result.response
  const body = await jsonBody<{ itemIconGroupId?: number; sortItems?: Array<{ id: number; sort: number }> }>(c)
  if (!body?.itemIconGroupId || !await groupBelongsToUser(c.env, body.itemIconGroupId, result.user.id))
    return forbidden(c)
  for (const item of body.sortItems ?? []) await run(c.env, 'UPDATE item_icons SET sort = ?, updated_at = datetime(\'now\') WHERE id = ? AND item_icon_group_id = ? AND user_id = ?', item.sort, item.id, body.itemIconGroupId, result.user.id)
  return success(c)
})

function isSafeExternalUrl(raw: string) {
  try {
    const url = new URL(raw)
    if (!['http:', 'https:'].includes(url.protocol))
      return false
    const host = url.hostname.toLowerCase()
    if (host === 'localhost' || host.endsWith('.localhost') || host === '::1' || host.startsWith('127.') || host.startsWith('10.') || host.startsWith('192.168.') || host.startsWith('169.254.') || host.startsWith('172.16.') || host.startsWith('172.17.') || host.startsWith('172.18.') || host.startsWith('172.19.') || host.startsWith('172.2') || host.startsWith('172.3'))
      return false
    return true
  }
  catch { return false }
}

const MAX_FAVICON_REDIRECTS = 5

async function fetchExternalResource(url: URL, signal: AbortSignal) {
  let current = url
  for (let redirects = 0; redirects <= MAX_FAVICON_REDIRECTS; redirects++) {
    const response = await fetch(current, {
      redirect: 'manual',
      signal,
      headers: { Accept: 'text/html,image/*' },
    })
    if (response.status < 300 || response.status >= 400)
      return { response, url: current }

    const location = response.headers.get('Location')
    if (!location || redirects === MAX_FAVICON_REDIRECTS)
      throw new Error('too many favicon redirects')
    const next = new URL(location, current)
    if (!isSafeExternalUrl(next.toString()))
      throw new Error('unsafe favicon redirect')
    current = next
  }
  throw new Error('too many favicon redirects')
}

api.post('/panel/itemIcon/getSiteFavicon', async (c) => {
  const result = await currentUserOrFailure(c)
  if (result.response)
    return result.response
  const body = await jsonBody<{ url?: string }>(c)
  if (!body?.url || !isSafeExternalUrl(body.url))
    return badRequest(c, 'only public http(s) URLs are allowed')
  const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 5000)
  try {
    const target = new URL(body.url)
    const fetched = await fetchExternalResource(target, controller.signal)
    const response = fetched.response
    const finalUrl = fetched.url
    const type = response.headers.get('content-type')?.split(';')[0].toLowerCase() ?? ''
    if (!type.startsWith('text/html') && !type.startsWith('image/'))
      return failure(c, -1, 'unsupported favicon content type')
    let iconUrl = new URL('/favicon.ico', finalUrl.origin).toString()
    if (type.startsWith('text/html')) {
      const html = (await response.text()).slice(0, 1_000_000)
      const match = html.match(/<link[^>]+(?:rel=["'][^"']*icon[^"']*["'][^>]*href|href=["'][^"']+["'][^>]*rel=["'][^"']*icon[^"']*["'])[^>]*>/i)
      const href = match?.[0].match(/href=["']([^"']+)["']/i)?.[1]
      if (href)
        iconUrl = new URL(href, finalUrl).toString()
    }
    else {
      iconUrl = finalUrl.toString()
    }
    if (!isSafeExternalUrl(iconUrl))
      return badRequest(c, 'unsafe favicon URL')
    return success(c, { iconUrl })
  }
  catch { return failure(c, -1, 'acquisition failed') }
  finally { clearTimeout(timeout) }
})

api.post('/panel/userConfig/get', async (c) => {
  const result = await publicUser(c)
  if (result instanceof Response)
    return result
  const row = await first<Record<string, unknown>>(c.env, 'SELECT * FROM user_configs WHERE user_id = ?', result.user.id)
  if (!row)
    return notFound(c)
  let panel: unknown = {}; let searchEngine: unknown = {}
  try { panel = JSON.parse(String(row.panel_json || '{}')) }
  catch { panel = {} }
  try { searchEngine = JSON.parse(String(row.search_engine_json || '{}')) }
  catch { searchEngine = {} }
  return success(c, { userId: result.user.id, panel, searchEngine })
})

api.post('/panel/userConfig/set', async (c) => {
  const result = await currentUserOrFailure(c)
  if (result.response)
    return result.response
  const body = await jsonBody<{ panel?: unknown; searchEngine?: unknown }>(c)
  if (!body || typeof body.panel !== 'object' || body.panel === null)
    return badRequest(c)
  const panel = JSON.stringify(body.panel); const searchEngine = JSON.stringify(body.searchEngine ?? {})
  if (panel.length > 100_000 || searchEngine.length > 100_000)
    return badRequest(c, 'configuration is too large')
  await run(c.env, `INSERT INTO user_configs (user_id, panel_json, search_engine_json) VALUES (?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET panel_json = excluded.panel_json, search_engine_json = excluded.search_engine_json, updated_at = datetime('now')`, result.user.id, panel, searchEngine)
  return success(c)
})

api.post('/system/moduleConfig/getByName', async (c) => {
  const result = await publicUser(c)
  if (result instanceof Response)
    return result
  const body = await jsonBody<{ name?: string }>(c)
  if (!body?.name || body.name.length > 255)
    return badRequest(c)
  const row = await first<{ value_json: string }>(c.env, 'SELECT value_json FROM module_configs WHERE user_id = ? AND name = ?', result.user.id, body.name)
  if (!row)
    return success(c, null)
  try { return success(c, JSON.parse(row.value_json)) }
  catch { return success(c, {}) }
})

api.post('/system/moduleConfig/save', async (c) => {
  const result = await currentUserOrFailure(c)
  if (result.response)
    return result.response
  const body = await jsonBody<{ name?: string; value?: unknown }>(c)
  if (!body?.name || body.name.length > 255 || typeof body.value !== 'object' || body.value === null)
    return badRequest(c)
  const value = JSON.stringify(body.value); if (value.length > 100_000)
    return badRequest(c)
  await run(c.env, `INSERT INTO module_configs (user_id, name, value_json) VALUES (?, ?, ?)
    ON CONFLICT(user_id, name) DO UPDATE SET value_json = excluded.value_json, updated_at = datetime('now')`, result.user.id, body.name, value)
  return success(c)
})

api.post('/system/custom/save', async (c) => {
  const result = await requireAdmin(c)
  if (result instanceof Response)
    return result
  const body = await jsonBody<{ css?: string; js?: string }>(c)
  if (!body || String(body.css ?? '').length > 500_000 || String(body.js ?? '').length > 500_000)
    return badRequest(c, 'custom asset is too large')
  const customAssets: Array<[string, string]> = [['index.css', String(body.css ?? '')], ['index.js', String(body.js ?? '')]]
  for (const [name, value] of customAssets) {
    await run(c.env, `INSERT INTO system_settings (config_name, config_value) VALUES (?, ?)
      ON CONFLICT(config_name) DO UPDATE SET config_value = excluded.config_value, updated_at = datetime('now')`, `custom_${name}`, value)
  }
  return success(c)
})

api.post('/file/uploadImg', async c => uploadFiles(c, 'imgfile'))
api.post('/file/uploadFiles', async c => uploadFiles(c, 'files[]'))

async function uploadFiles(c: Parameters<typeof currentUserOrFailure>[0], field: string) {
  const result = await currentUserOrFailure(c)
  if (result.response)
    return result.response
  const form = await c.req.raw.formData().catch(() => null)
  const values = form?.getAll(field).filter((value): value is File => value instanceof File) ?? []
  if (!values.length)
    return failure(c, 1300)
  const storage = new R2StorageService(c.env); const maxBytes = envNumber(c.env.MAX_UPLOAD_BYTES, 10 * 1024 * 1024, 1024, 50 * 1024 * 1024)
  const successes: Record<string, string> = {}; const errors: string[] = []
  for (const file of values) {
    try {
      const saved = await storage.putUserFile(result.user.id, file, maxBytes)
      await run(c.env, 'INSERT INTO files (user_id, object_key, file_name, content_type, size, ext) VALUES (?, ?, ?, ?, ?, ?)', result.user.id, saved.key, file.name.slice(0, 255), saved.contentType, saved.size, saved.ext)
      successes[file.name] = fileUrl(saved.key)
    }
    catch { errors.push(file.name) }
  }
  if (field === 'imgfile')
    return Object.keys(successes).length ? success(c, { imageUrl: Object.values(successes)[0] }) : failure(c, 1300)
  return success(c, { succMap: successes, errFiles: errors })
}

api.post('/file/getList', async (c) => {
  const result = await currentUserOrFailure(c)
  if (result.response)
    return result.response
  const rows = await all<Record<string, unknown>>(c.env, 'SELECT * FROM files WHERE user_id = ? ORDER BY created_at DESC', result.user.id)
  return success(c, { list: rows.map(row => ({ id: Number(row.id), src: fileUrl(String(row.object_key)), fileName: row.file_name, createTime: row.created_at, updateTime: row.updated_at, path: fileUrl(String(row.object_key)), size: Number(row.size), contentType: row.content_type })), count: rows.length })
})

api.post('/file/deletes', async (c) => {
  const result = await currentUserOrFailure(c)
  if (result.response)
    return result.response
  const body = await jsonBody<{ ids?: number[] }>(c); const storage = new R2StorageService(c.env)
  for (const id of body?.ids ?? []) {
    const row = await first<{ object_key: string }>(c.env, 'SELECT object_key FROM files WHERE id = ? AND user_id = ?', id, result.user.id)
    if (row) { await storage.delete(row.object_key); await run(c.env, 'DELETE FROM files WHERE id = ? AND user_id = ?', id, result.user.id) }
  }
  return success(c)
})

api.post('/about', c => success(c, { versionName: c.env.APP_NAME || 'Cloudflare', versionCode: 'cloudflare' }))

api.post('/notice/getListByDisplayType', async (c) => {
  const body = await jsonBody<{ displayType?: number[] }>(c)
  const types = body?.displayType?.filter(Number.isInteger) ?? []
  if (!types.length)
    return success(c, { list: [], count: 0 })
  const placeholders = types.map(() => '?').join(',')
  const rows = await all(c.env, `SELECT * FROM notices WHERE display_type IN (${placeholders}) ORDER BY created_at DESC`, ...types)
  return success(c, { list: rows, count: rows.length })
})

api.get('/openness/loginConfig', async (c) => {
  const row = await first<{ config_value: string }>(c.env, 'SELECT config_value FROM system_settings WHERE config_name = ?', 'system_application')
  let config: { loginCaptcha?: boolean; register?: { openRegister?: boolean; emailSuffix?: string } } = {}
  try { config = JSON.parse(row?.config_value ?? '{}') }
  catch { config = {} }
  return success(c, { loginCaptcha: Boolean(config.loginCaptcha), register: config.register ?? { openRegister: c.env.ALLOW_REGISTRATION === 'true', emailSuffix: '' } })
})

api.get('/openness/getDisclaimer', async c => success(c, (await first<{ config_value: string }>(c.env, 'SELECT config_value FROM system_settings WHERE config_name = ?', 'disclaimer'))?.config_value ?? ''))
api.get('/openness/getAboutDescription', async c => success(c, (await first<{ config_value: string }>(c.env, 'SELECT config_value FROM system_settings WHERE config_name = ?', 'web_about_description'))?.config_value ?? ''))

api.get('/openness/bingWallpaper', async (c) => {
  const requestedCount = Number(c.req.query('n') || 1)
  const n = Number.isFinite(requestedCount) ? Math.min(8, Math.max(1, Math.floor(requestedCount))) : 1
  for (const host of ['https://www.bing.com', 'https://cn.bing.com']) {
    const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 8000)
    try {
      const response = await fetch(`${host}/HPImageArchive.aspx?format=js&idx=0&n=${n}&mkt=zh-CN`, { signal: controller.signal, headers: { 'User-Agent': 'Sun-Panel/Cloudflare', 'Accept': 'application/json' } })
      if (!response.ok)
        continue
      const data = await response.json() as { images?: Array<{ url?: string }> }
      const urls = (data.images ?? []).map((image: { url?: string }) => image.url ? `${host}${image.url}` : '').filter(Boolean)
      if (urls.length)
        return success(c, { urls, url: urls[0] })
    }
    catch { /* Try the alternate Bing host. */ }
    finally { clearTimeout(timeout) }
  }
  return failure(c, -1, '获取 Bing 壁纸失败')
})

api.post('/system/monitor/getAll', c => success(c, { runtime: 'cloudflare-workers', capabilities: { hostMonitor: false } }))
api.post('/system/monitor/getCpuState', c => success(c, { supported: false, capability: 'hostMonitor' }))
api.post('/system/monitor/getMemonyState', c => success(c, { supported: false, capability: 'hostMonitor' }))
api.post('/system/monitor/getDiskStateByPath', c => success(c, { supported: false, capability: 'hostMonitor' }))
api.post('/system/monitor/getDiskMountpoints', c => success(c, { supported: false, capability: 'hostMonitor', mountpoints: [] }))

api.get('/system/sso/providers', async (c) => {
  const rows = await all<Record<string, unknown>>(c.env, 'SELECT provider, name FROM sso_configs WHERE enabled = 1 ORDER BY name')
  return success(c, rows.map(row => ({ provider: row.provider, name: row.name })))
})

function ssoSecret(env: Env, provider: string) {
  const key = `SSO_${provider.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_CLIENT_SECRET`
  return typeof env[key] === 'string' ? env[key] as string : ''
}

async function ssoDiscovery(issuer: string) {
  const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 5000)
  try {
    const response = await fetch(`${issuer.replace(/\/$/, '')}/.well-known/openid-configuration`, { signal: controller.signal })
    if (!response.ok)
      return null
    return await response.json() as { authorization_endpoint?: string; token_endpoint?: string; userinfo_endpoint?: string }
  }
  catch { return null }
  finally { clearTimeout(timeout) }
}

function callbackUrl(c: Parameters<typeof currentUserOrFailure>[0], provider: string) {
  return new URL(`/api/system/sso/callback/${encodeURIComponent(provider)}`, c.req.url).toString()
}

function ssoRedirect(c: Parameters<typeof currentUserOrFailure>[0], message?: string, token?: string) {
  const url = new URL('/#/login', c.req.url)
  if (message)
    url.hash = `/login?ssoError=${encodeURIComponent(message)}`
  if (token)
    url.hash = `/login?ssoToken=${encodeURIComponent(token)}`
  return c.redirect(url.toString(), 302)
}

api.get('/system/sso/login/:provider', async (c) => {
  const provider = c.req.param('provider')
  const config = await first<Record<string, unknown>>(c.env, 'SELECT * FROM sso_configs WHERE provider = ? AND enabled = 1', provider)
  if (!config)
    return ssoRedirect(c, 'Provider is not configured')
  const clientId = String(config.client_id ?? ''); const clientSecret = ssoSecret(c.env, provider)
  if (!clientId || !clientSecret)
    return ssoRedirect(c, 'SSO secret is not configured')
  let authorizationEndpoint = provider === 'github' ? 'https://github.com/login/oauth/authorize' : provider === 'google' ? 'https://accounts.google.com/o/oauth2/v2/auth' : ''
  if (!authorizationEndpoint)
    authorizationEndpoint = (await ssoDiscovery(String(config.issuer_url ?? '')))?.authorization_endpoint ?? ''
  if (!authorizationEndpoint)
    return ssoRedirect(c, 'SSO provider discovery failed')
  const state = await secureToken(24)
  const sessionToken = c.req.query('token') ?? ''
  const sessionHash = sessionToken ? await sha256(sessionToken) : ''
  await run(c.env, 'INSERT INTO verification_codes (target, purpose, code_hash, expires_at) VALUES (?, ?, ?, ?)', await sha256(state), `sso:${provider}`, sessionHash, new Date(Date.now() + 10 * 60_000).toISOString())
  const query = new URLSearchParams({ client_id: clientId, redirect_uri: callbackUrl(c, provider), response_type: 'code', state, scope: provider === 'github' ? 'read:user user:email' : 'openid profile email' })
  return c.redirect(`${authorizationEndpoint}?${query.toString()}`, 302)
})

api.get('/system/sso/callback/:provider', async (c) => {
  const provider = c.req.param('provider'); const code = c.req.query('code'); const state = c.req.query('state')
  if (!code || !state)
    return ssoRedirect(c, 'Missing code or state')
  const stateRow = await first<{ id: number; code_hash: string }>(c.env, 'SELECT id, code_hash FROM verification_codes WHERE target = ? AND purpose = ? AND expires_at > ? AND consumed_at IS NULL', await sha256(state), `sso:${provider}`, new Date().toISOString())
  if (!stateRow)
    return ssoRedirect(c, 'Invalid or expired state')
  await run(c.env, 'UPDATE verification_codes SET consumed_at = datetime(\'now\') WHERE id = ?', stateRow.id)
  const config = await first<Record<string, unknown>>(c.env, 'SELECT * FROM sso_configs WHERE provider = ? AND enabled = 1', provider)
  if (!config)
    return ssoRedirect(c, 'Provider is not configured')
  const clientId = String(config.client_id ?? ''); const clientSecret = ssoSecret(c.env, provider)
  let tokenEndpoint = provider === 'github' ? 'https://github.com/login/oauth/access_token' : provider === 'google' ? 'https://oauth2.googleapis.com/token' : ''
  let userinfoEndpoint = provider === 'github' ? 'https://api.github.com/user' : provider === 'google' ? 'https://openidconnect.googleapis.com/v1/userinfo' : ''
  if (!tokenEndpoint || !userinfoEndpoint) { const discovery = await ssoDiscovery(String(config.issuer_url ?? '')); tokenEndpoint = discovery?.token_endpoint ?? ''; userinfoEndpoint = discovery?.userinfo_endpoint ?? '' }
  if (!tokenEndpoint || !userinfoEndpoint)
    return ssoRedirect(c, 'SSO provider discovery failed')
  try {
    const tokenResponse = await fetch(tokenEndpoint, { method: 'POST', headers: { 'Accept': 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, code, redirect_uri: callbackUrl(c, provider), grant_type: 'authorization_code' }) })
    const tokenData = await tokenResponse.json() as { access_token?: string }
    if (!tokenResponse.ok || !tokenData.access_token)
      return ssoRedirect(c, 'SSO token exchange failed')
    const userResponse = await fetch(userinfoEndpoint, { headers: { Authorization: `Bearer ${tokenData.access_token}`, Accept: 'application/json' } })
    const profile = await userResponse.json() as { id?: string | number; sub?: string; email?: string; name?: string; login?: string }
    const providerUid = String(profile.sub ?? profile.id ?? '')
    if (!providerUid)
      return ssoRedirect(c, 'SSO user identity missing')
    if (stateRow.code_hash) {
      const bindingUser = await first<Record<string, unknown>>(c.env, 'SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?', stateRow.code_hash, new Date().toISOString())
      if (!bindingUser)
        return ssoRedirect(c, 'Session expired, please login again before binding')
      const existing = await first<{ user_id: number }>(c.env, 'SELECT user_id FROM user_auth WHERE provider = ? AND provider_uid = ? AND deleted_at IS NULL', provider, providerUid)
      if (existing && existing.user_id !== Number(bindingUser.id))
        return ssoRedirect(c, 'This account is already bound to another user')
      if (!existing)
        await run(c.env, 'INSERT INTO user_auth (user_id, provider, provider_uid) VALUES (?, ?, ?)', bindingUser.id, provider, providerUid)
      return ssoRedirect(c, 'Bind success')
    }
    const auth = await first<{ user_id: number }>(c.env, 'SELECT user_id FROM user_auth WHERE provider = ? AND provider_uid = ? AND deleted_at IS NULL', provider, providerUid)
    let userRow = auth ? await first<Record<string, unknown>>(c.env, 'SELECT * FROM users WHERE id = ? AND status = 1 AND deleted_at IS NULL', auth.user_id) : null
    if (!userRow) {
      const baseUsername = String(profile.email || `${providerUid}@${provider}`).slice(0, 80)
      let username = baseUsername; let suffix = 0
      while (await first(c.env, 'SELECT id FROM users WHERE username = ?', username)) username = `${baseUsername.slice(0, 74)}${++suffix}`
      const name = String(profile.name || profile.login || username).slice(0, 20)
      const created = await c.env.DB.prepare('INSERT INTO users (username, password_hash, name, mail, status, role) VALUES (?, ?, ?, ?, 1, 2)').bind(username, await hashPassword(await secureToken(24)), name, String(profile.email ?? '').slice(0, 50)).run()
      await run(c.env, 'INSERT INTO user_auth (user_id, provider, provider_uid) VALUES (?, ?, ?)', created.meta.last_row_id, provider, providerUid)
      userRow = await first<Record<string, unknown>>(c.env, 'SELECT * FROM users WHERE id = ?', created.meta.last_row_id)
    }
    if (!userRow)
      return ssoRedirect(c, 'Could not create user')
    const user = mapUser(userRow); return ssoRedirect(c, undefined, await createSession(c.env, user))
  }
  catch { return ssoRedirect(c, 'SSO callback failed') }
})

api.post('/system/sso/getUserBindings', async (c) => {
  const result = await currentUserOrFailure(c); if (result.response)
    return result.response
  const rows = await all(c.env, 'SELECT provider, provider_uid AS providerUid, created_at AS createdAt FROM user_auth WHERE user_id = ? AND deleted_at IS NULL', result.user.id)
  return success(c, rows)
})

api.post('/system/sso/unbind', async (c) => {
  const result = await currentUserOrFailure(c); if (result.response)
    return result.response
  const body = await jsonBody<{ provider?: string }>(c); if (!body?.provider)
    return badRequest(c)
  await run(c.env, 'DELETE FROM user_auth WHERE user_id = ? AND provider = ?', result.user.id, body.provider)
  return success(c)
})

api.post('/system/ssoConfig/getList', async (c) => {
  const result = await requireAdmin(c); if (result instanceof Response)
    return result
  const rows = await all<Record<string, unknown>>(c.env, 'SELECT provider, enabled, name, client_id AS clientId, issuer_url AS issuerUrl, saml_metadata AS samlMetadata, ext FROM sso_configs ORDER BY provider')
  return success(c, rows.map(row => ({ ...row, clientSecret: '' })))
})

api.post('/system/ssoConfig/save', async (c) => {
  const result = await requireAdmin(c); if (result instanceof Response)
    return result
  const body = await jsonBody<{ provider?: string; enabled?: number; name?: string; clientId?: string; issuerUrl?: string; samlMetadata?: string; ext?: string }>(c)
  if (!body?.provider || !/^[a-z0-9_-]{1,50}$/i.test(body.provider))
    return badRequest(c)
  await run(c.env, `INSERT INTO sso_configs (provider, enabled, name, client_id, issuer_url, saml_metadata, ext) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(provider) DO UPDATE SET enabled = excluded.enabled, name = excluded.name, client_id = excluded.client_id, issuer_url = excluded.issuer_url, saml_metadata = excluded.saml_metadata, ext = excluded.ext, updated_at = datetime('now')`, body.provider, body.enabled ? 1 : 0, String(body.name ?? body.provider).slice(0, 50), String(body.clientId ?? '').slice(0, 255), String(body.issuerUrl ?? '').slice(0, 255), String(body.samlMetadata ?? ''), String(body.ext ?? ''))
  return success(c)
})

api.get('/uploads/*', async (c) => {
  const key = decodeUploadKey(c.req.path, '/api/uploads/')
  if (key === null)
    return notFound(c)
  return uploadResponse(c.env, key, c.req.method)
})

api.get('/custom/:name', async (c) => {
  const name = c.req.param('name')
  if (!['index.css', 'index.js'].includes(name))
    return notFound(c)
  const row = await first<{ config_value: string; updated_at: string }>(c.env, 'SELECT config_value, updated_at FROM system_settings WHERE config_name = ?', `custom_${name}`)
  const content = row?.config_value ?? ''
  return new Response(content, { headers: { 'Content-Type': name.endsWith('.css') ? 'text/css; charset=utf-8' : 'application/javascript; charset=utf-8', 'Cache-Control': 'no-cache', 'ETag': `W/"${row?.updated_at ?? 'empty'}"` } })
})

api.post('/openapi/keys', async (c) => {
  const result = await currentUserOrFailure(c); if (result.response)
    return result.response
  const body = await jsonBody<{ name?: string }>(c); const raw = `sp_${await secureToken(30)}`
  await run(c.env, 'INSERT INTO api_keys (user_id, name, key_hash, key_prefix) VALUES (?, ?, ?, ?)', result.user.id, String(body?.name ?? 'API key').slice(0, 80), await sha256(raw), raw.slice(0, 12))
  return success(c, { key: raw, name: body?.name ?? 'API key' })
})
api.get('/openapi/keys', async (c) => {
  const result = await currentUserOrFailure(c); if (result.response)
    return result.response
  return success(c, await all(c.env, 'SELECT id, name, key_prefix AS keyPrefix, enabled, created_at AS createdAt, last_used_at AS lastUsedAt FROM api_keys WHERE user_id = ? ORDER BY created_at DESC', result.user.id))
})
api.delete('/openapi/keys/:id', async (c) => {
  const result = await currentUserOrFailure(c); if (result.response)
    return result.response
  await run(c.env, 'DELETE FROM api_keys WHERE id = ? AND user_id = ?', Number(c.req.param('id')), result.user.id); return success(c)
})

api.get('/openapi/icon-groups', async (c) => {
  const user = await openApiUser(c); if (!user)
    return unauthorized(c)
  const rows = await all<Record<string, unknown>>(c.env, 'SELECT * FROM item_icon_groups WHERE user_id = ? AND deleted_at IS NULL ORDER BY sort, created_at', user.id)
  return success(c, rows.map(groupFromRow))
})
api.get('/openapi/icons', async (c) => {
  const user = await openApiUser(c); if (!user)
    return unauthorized(c)
  const rows = await all<Record<string, unknown>>(c.env, 'SELECT * FROM item_icons WHERE user_id = ? AND deleted_at IS NULL ORDER BY item_icon_group_id, sort, created_at', user.id)
  return success(c, rows.map(iconFromRow))
})

api.onError((error, c) => { console.error(JSON.stringify({ event: 'worker_error', message: safeError(error), path: c.req.path })); return failure(c, 1200) })
