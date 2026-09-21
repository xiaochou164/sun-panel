import type { Context } from 'hono'

export const ERROR_MESSAGES: Record<number, string> = {
  1000: 'Not logged in yet',
  1001: 'Login expired',
  1003: 'Incorrect username or password',
  1004: 'Account disabled or not activated',
  1005: 'No current permission for operation',
  1006: 'Account does not exist',
  1007: 'Old password error',
  1200: 'Database error',
  1201: 'Please keep at least one',
  1202: 'No data record found',
  1300: 'Upload failed',
  1301: 'Unsupported file format',
  1400: 'Parameter format error',
}

export function success<T>(c: Context, data?: T) {
  return c.json(data === undefined ? { code: 0, msg: 'OK' } : { code: 0, msg: 'OK', data })
}

export function failure(c: Context, code = -1, msg?: string, data?: unknown) {
  return c.json({ code, msg: msg ?? ERROR_MESSAGES[code] ?? 'Server error', ...(data === undefined ? {} : { data }) })
}

export const badRequest = (c: Context, msg = 'Parameter format error') => failure(c, 1400, msg)
export const unauthorized = (c: Context, code = 1000) => failure(c, code)
export const forbidden = (c: Context) => failure(c, 1005)
export const notFound = (c: Context) => failure(c, 1202)

export function safeError(error: unknown): string {
  return error instanceof Error ? error.message : 'unexpected error'
}
