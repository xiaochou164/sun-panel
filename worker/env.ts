export interface Env {
  DB: D1Database
  UPLOADS: R2Bucket
  ASSETS: Fetcher
  APP_NAME: string
  SESSION_TTL_SECONDS?: string
  MAX_UPLOAD_BYTES?: string
  ALLOW_REGISTRATION?: string
  BOOTSTRAP_SECRET?: string
  SSO_GITHUB_CLIENT_SECRET?: string
  SSO_GOOGLE_CLIENT_SECRET?: string
  MAIL_PROVIDER_URL?: string
  MAIL_PROVIDER_TOKEN?: string
  [key: string]: unknown
}

export interface User {
  id: number
  username: string
  name: string
  headImage: string
  status: number
  role: number
  mail: string
  referralCode: string
}

export interface SessionUser extends User {
  sessionToken: string
}

export const envNumber = (value: string | undefined, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback
}
