import type { Env } from '../env'
import { secureToken } from '../lib/crypto'

const allowedTypes = new Map([
  ['image/png', '.png'], ['image/jpeg', '.jpg'], ['image/gif', '.gif'],
  ['image/webp', '.webp'], ['image/svg+xml', '.svg'], ['image/x-icon', '.ico'],
])

export class R2StorageService {
  constructor(private readonly env: Env) {}

  async putUserFile(userId: number, file: File, maxBytes: number) {
    const contentType = file.type.toLowerCase()
    const ext = allowedTypes.get(contentType)
    if (!ext)
      throw new Error('Unsupported file format')
    if (file.size <= 0 || file.size > maxBytes)
      throw new Error('File is too large')
    const key = `users/${userId}/${new Date().toISOString().slice(0, 10)}/${await secureToken(18)}${ext}`
    await this.env.UPLOADS.put(key, file.stream(), {
      httpMetadata: { contentType, cacheControl: 'public, max-age=31536000, immutable' },
      customMetadata: { owner: String(userId), originalName: file.name.slice(0, 255) },
    })
    return { key, contentType, size: file.size, ext }
  }

  async get(key: string) { return this.env.UPLOADS.get(key) }
  async head(key: string) { return this.env.UPLOADS.head(key) }
  async delete(key: string) { await this.env.UPLOADS.delete(key) }
}

export function safeObjectKey(key: string) {
  return /^users\/\d+\/\d{4}-\d{2}-\d{2}\/[A-Za-z0-9_-]+\.(png|jpg|gif|webp|svg|ico)$/.test(key)
}

const safePathSegment = /^[A-Za-z0-9._-]+$/

export function isSafePanelIconName(name: string) {
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(name) && !name.includes('..')
}

function safeRelativePath(key: string) {
  if (!key || key.length > 512 || key.startsWith('/') || key.includes('\\') || key.includes('\0'))
    return false
  return key.split('/').every(segment => segment !== '.' && segment !== '..' && safePathSegment.test(segment))
}

/**
 * Resolve a public /uploads/<key> request to candidate R2 object keys.
 *
 * - New uploads live under users/<id>/<date>/<random>.<ext>.
 * - Legacy migrations copy files to legacy/<path> and unreferenced files to
 *   legacy/orphans/<path>, while old database rows still point at
 *   /uploads/<path>. Try both before giving up.
 * - Legacy shortcut icons point at /uploads/panel-icons/<name>; the exact
 *   files may have been migrated under legacy/ or legacy/orphans/.
 */
export function uploadObjectKeys(key: string) {
  if (safeObjectKey(key))
    return [key]
  if (!safeRelativePath(key))
    return []
  if (key.startsWith('legacy/'))
    return [key]
  if (key.startsWith('panel-icons/')) {
    if (!isSafePanelIconName(key.slice('panel-icons/'.length)))
      return []
    return [key, `legacy/${key}`, `legacy/orphans/${key}`]
  }
  return [`legacy/${key}`, `legacy/orphans/${key}`]
}

export function fileUrl(key: string) { return `/uploads/${key}` }
