import type { Context } from 'hono'
import type { Env, SessionUser, User } from '../env'
import { envNumber } from '../env'
import { countUsers, first, mapUser, run, tokenHash } from '../lib/db'
import { hashPassword, legacyPasswordHash, secureToken, verifyPassword } from '../lib/crypto'
import { failure, forbidden, unauthorized } from '../lib/response'

export type AppContext = Context<{ Bindings: Env; Variables: { user: SessionUser; visitMode: number } }>

export async function createSession(env: Env, user: User) {
  const token = await secureToken(32)
  const tokenDigest = await tokenHash(token)
  const ttl = envNumber(env.SESSION_TTL_SECONDS, 604800, 300, 31_536_000)
  const expires = new Date(Date.now() + ttl * 1000).toISOString()
  await run(env, 'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', tokenDigest, user.id, expires)
  return token
}

export async function deleteSession(env: Env, token: string) {
  await run(env, 'DELETE FROM sessions WHERE token_hash = ?', await tokenHash(token))
}

export function readToken(c: Context): string {
  const authorization = c.req.header('Authorization')
  if (authorization?.toLowerCase().startsWith('bearer '))
    return authorization.slice(7).trim()
  return c.req.header('token') ?? c.req.query('token') ?? ''
}

export async function userFromToken(env: Env, token: string): Promise<SessionUser | null> {
  if (!token)
    return null
  const row = await first<Record<string, unknown>>(env, `
    SELECT u.*, s.expires_at AS session_expires_at
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND u.deleted_at IS NULL`, await tokenHash(token))
  if (!row || Number(row.status) !== 1 || !row.session_expires_at || new Date(String(row.session_expires_at)).getTime() <= Date.now())
    return null

  await run(env, 'UPDATE sessions SET last_seen_at = datetime(\'now\') WHERE token_hash = ?', await tokenHash(token))
  return { ...mapUser(row), sessionToken: token }
}

export async function optionalUser(c: AppContext): Promise<SessionUser | null> {
  const current = await userFromToken(c.env, readToken(c))
  if (current)
    c.set('user', current)
  return current
}

export async function requireUser(c: AppContext): Promise<SessionUser | Response> {
  const current = await optionalUser(c)
  return current ?? unauthorized(c)
}

export async function requireAdmin(c: AppContext): Promise<SessionUser | Response> {
  const current = await requireUser(c)
  if (current instanceof Response)
    return current
  return current.role === 1 ? current : forbidden(c)
}

export async function publicUser(c: AppContext): Promise<{ user: SessionUser; visitMode: number } | Response> {
  const current = await optionalUser(c)
  if (current)
    return { user: current, visitMode: 0 }
  const setting = await first<{ config_value: string }>(c.env, 'SELECT config_value FROM system_settings WHERE config_name = ?', 'panel_public_user_id')
  const publicId = Number(setting?.config_value)
  if (!publicId)
    return unauthorized(c, 1001)
  const row = await first<Record<string, unknown>>(c.env, 'SELECT * FROM users WHERE id = ? AND deleted_at IS NULL AND status = 1', publicId)
  if (!row)
    return unauthorized(c, 1001)
  return { user: { ...mapUser(row), sessionToken: '' }, visitMode: 1 }
}

export async function login(env: Env, username: string, password: string): Promise<{ user: User; token: string } | { code: number }> {
  const row = await first<Record<string, unknown>>(env, 'SELECT * FROM users WHERE username = ? AND deleted_at IS NULL', username.trim())
  if (!row)
    return { code: 1003 }
  if (Number(row.status) !== 1)
    return { code: 1004 }
  const stored = String(row.password_hash ?? '')
  let valid = false
  let shouldUpgrade = false
  if (stored.startsWith('pbkdf2$')) {
    const result = await verifyPassword(password, stored)
    valid = result.valid
    shouldUpgrade = result.needsUpgrade
  }
  else {
    const legacy = String(row.legacy_password ?? stored)
    valid = legacy === await legacyPasswordHash(password)
    shouldUpgrade = valid
  }
  if (!valid)
    return { code: 1003 }
  if (shouldUpgrade)
    await run(env, 'UPDATE users SET password_hash = ?, legacy_password = NULL, updated_at = datetime(\'now\') WHERE id = ?', await hashPassword(password), row.id)
  const user = mapUser(row)
  const token = await createSession(env, user)
  return { user, token }
}

export async function ensureFirstAdmin(env: Env, username: string, password: string, name = username): Promise<User | { code: number }> {
  if (!/^[^\s@]{3,80}(?:@[^\s@]+)?$/.test(username) || password.length < 8 || password.length > 200)
    return { code: 1400 }
  if (await countUsers(env) !== 0)
    return { code: 1005 }
  const result = await env.DB.prepare('INSERT INTO users (username, password_hash, name, status, role) VALUES (?, ?, ?, 1, 1)').bind(username.trim(), await hashPassword(password), name.trim().slice(0, 20) || username.trim()).run()
  return { id: Number(result.meta.last_row_id), username: username.trim(), name: name.trim().slice(0, 20) || username.trim(), headImage: '', status: 1, role: 1, mail: '', referralCode: '' }
}

export function isUser(value: User | { code: number }): value is User {
  return !('code' in value)
}

export async function currentUserOrFailure(c: AppContext) {
  const result = await requireUser(c)
  return result instanceof Response ? { response: result } : { user: result }
}

export async function checkBootstrap(c: AppContext) {
  const configured = await first<{ count: number }>(c.env, 'SELECT COUNT(*) AS count FROM users')
  const secret = c.req.header('X-Bootstrap-Secret')
  if (Number(configured?.count ?? 0) > 0 && (!c.env.BOOTSTRAP_SECRET || secret !== c.env.BOOTSTRAP_SECRET))
    return failure(c, 1005)
  return null
}
