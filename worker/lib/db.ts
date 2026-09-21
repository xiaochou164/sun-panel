import type { Env, User } from '../env'
import { sha256 } from './crypto'

export async function first<T>(env: Env, sql: string, ...args: unknown[]): Promise<T | null> {
  return env.DB.prepare(sql).bind(...args).first<T>()
}

export async function all<T>(env: Env, sql: string, ...args: unknown[]): Promise<T[]> {
  const result = await env.DB.prepare(sql).bind(...args).all<T>()
  return result.results ?? []
}

export async function run(env: Env, sql: string, ...args: unknown[]) {
  return env.DB.prepare(sql).bind(...args).run()
}

export function mapUser(row: Record<string, unknown>): User {
  return {
    id: Number(row.id),
    username: String(row.username ?? ''),
    name: String(row.name ?? ''),
    headImage: String(row.head_image ?? ''),
    status: Number(row.status ?? 1),
    role: Number(row.role ?? 2),
    mail: String(row.mail ?? ''),
    referralCode: String(row.referral_code ?? ''),
  }
}

export async function countUsers(env: Env): Promise<number> {
  const row = await first<{ count: number }>(env, 'SELECT COUNT(*) AS count FROM users WHERE deleted_at IS NULL')
  return Number(row?.count ?? 0)
}

export async function tokenHash(token: string) {
  return sha256(token)
}
