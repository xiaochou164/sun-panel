import { Hono } from 'hono'
import type { Env, SessionUser } from '../env'
import { all, first, run } from '../lib/db'
import { badRequest, notFound, success } from '../lib/response'
import { currentUserOrFailure } from '../services/auth'

interface BookmarkVariables { user: SessionUser; visitMode: number }
export const bookmarks = new Hono<{ Bindings: Env; Variables: BookmarkVariables }>()

async function body<T>(c: any): Promise<T | null> {
  try { return await c.req.json() as T }
  catch { return null }
}

function integer(value: unknown, fallback = 0) {
  const n = Number(value)
  return Number.isInteger(n) ? n : fallback
}

function tags(value: unknown): string[] | null {
  if (value === undefined)
    return null
  if (!Array.isArray(value) || value.length > 50 || value.some(tag => typeof tag !== 'string' || !tag.trim() || tag.length > 80))
    return null
  return [...new Set(value.map(tag => tag.trim()))]
}

function bookmarkRow(row: Record<string, unknown>, tagList: string[] = []) {
  return {
    id: Number(row.id), userId: Number(row.user_id), folderId: row.folder_id == null ? null : Number(row.folder_id),
    title: String(row.title ?? ''), url: String(row.url ?? ''), description: String(row.description ?? ''),
    note: String(row.note ?? ''), favicon: String(row.favicon ?? ''),
    icon: (() => { try { return JSON.parse(String(row.icon_json ?? '{}')) } catch { return {} } })(),
    sort: Number(row.sort ?? 0), isFavorite: Boolean(Number(row.is_favorite ?? 0)),
    tags: tagList, createTime: row.created_at, updateTime: row.updated_at, deletedAt: row.deleted_at ?? null,
  }
}

async function loadBookmark(c: any, id: number, userId: number, includeDeleted = false) {
  const row = await first<Record<string, unknown>>(c.env, `SELECT * FROM bookmarks WHERE id = ? AND user_id = ? ${includeDeleted ? '' : 'AND deleted_at IS NULL'}`, id, userId)
  if (!row) return null
  const tagRows = await all<{ tag: string }>(c.env, 'SELECT tag FROM bookmark_tags WHERE bookmark_id = ? ORDER BY tag', id)
  return bookmarkRow(row, tagRows.map(item => item.tag))
}

async function folderBelongs(c: any, id: number, userId: number, includeDeleted = false) {
  return Boolean(await first(c.env, `SELECT id FROM bookmark_folders WHERE id = ? AND user_id = ? ${includeDeleted ? '' : 'AND deleted_at IS NULL'}`, id, userId))
}

async function saveTags(c: any, bookmarkId: number, list: string[]) {
  await run(c.env, 'DELETE FROM bookmark_tags WHERE bookmark_id = ?', bookmarkId)
  for (const tag of list)
    await run(c.env, 'INSERT INTO bookmark_tags (bookmark_id, tag) VALUES (?, ?)', bookmarkId, tag)
}

// Tags summary is declared before /:id so "tags" is not interpreted as an id.
bookmarks.get('/bookmarks/tags/summary', async c => {
  const result = await currentUserOrFailure(c)
  if (result.response) return result.response
  const rows = await all<Record<string, unknown>>(c.env, `SELECT bt.tag, COUNT(*) AS count
    FROM bookmark_tags bt JOIN bookmarks b ON b.id = bt.bookmark_id
    WHERE b.user_id = ? AND b.deleted_at IS NULL GROUP BY bt.tag ORDER BY count DESC, bt.tag`, result.user.id)
  return success(c, { list: rows.map(row => ({ tag: String(row.tag), count: Number(row.count) })), count: rows.length })
})

bookmarks.get('/bookmarks', async c => {
  const result = await currentUserOrFailure(c)
  if (result.response) return result.response
  const includeDeleted = c.req.query('includeDeleted') === '1' || c.req.query('includeDeleted') === 'true'
  const folderId = c.req.query('folderId')
  const tag = c.req.query('tag')?.trim()
  const query = c.req.query('q')?.trim()
  const clauses = ['b.user_id = ?']; const args: unknown[] = [result.user.id]
  if (!includeDeleted) clauses.push('b.deleted_at IS NULL')
  if (folderId !== undefined) { const id = integer(folderId, -1); if (id < 0) return badRequest(c, 'folderId must be an integer'); clauses.push('b.folder_id = ?'); args.push(id) }
  if (tag) { clauses.push('EXISTS (SELECT 1 FROM bookmark_tags bt2 WHERE bt2.bookmark_id = b.id AND bt2.tag = ?)'); args.push(tag) }
  if (query) {
    const like = `%${query}%`
    clauses.push('(b.title LIKE ? OR b.url LIKE ? OR b.description LIKE ? OR b.note LIKE ? OR EXISTS (SELECT 1 FROM bookmark_tags bt3 WHERE bt3.bookmark_id = b.id AND bt3.tag LIKE ?))')
    args.push(like, like, like, like, like)
  }
  const rows = await all<Record<string, unknown>>(c.env, `SELECT b.* FROM bookmarks b WHERE ${clauses.join(' AND ')} ORDER BY b.sort, b.created_at`, ...args)
  const list = await Promise.all(rows.map(row => loadBookmark(c, Number(row.id), result.user.id, includeDeleted)))
  const legacy = c.req.query('legacy') === '1' ? await all(c.env, 'SELECT * FROM bookmark_legacy_webpage_items WHERE user_id = ? AND deleted_at IS NULL ORDER BY created_at', result.user.id) : []
  return success(c, { list: list.filter(Boolean), count: list.length, legacy })
})

bookmarks.get('/bookmarks/:id', async c => {
  const result = await currentUserOrFailure(c)
  if (result.response) return result.response
  const item = await loadBookmark(c, integer(c.req.param('id'), -1), result.user.id, c.req.query('includeDeleted') === '1')
  return item ? success(c, item) : notFound(c)
})

async function createBookmark(c: any, userId: number, input: Record<string, unknown>, id?: number) {
  const title = typeof input.title === 'string' ? input.title.trim() : ''
  const url = typeof input.url === 'string' ? input.url.trim() : ''
  if (!title || title.length > 255 || !url || url.length > 2000) return { error: 'title and url are required' }
  const folderId = input.folderId == null ? null : integer(input.folderId, -1)
  if (folderId !== null && (folderId < 1 || !await folderBelongs(c, folderId, userId))) return { error: 'invalid folderId' }
  const tagList = tags(input.tags)
  if (input.tags !== undefined && tagList === null) return { error: 'tags must be an array of at most 50 non-empty strings' }
  const description = String(input.description ?? '').slice(0, 2000)
  const note = String(input.note ?? '').slice(0, 10000)
  const favicon = String(input.favicon ?? '').slice(0, 2000)
  const icon = JSON.stringify(input.icon && typeof input.icon === 'object' ? input.icon : {})
  const favorite = input.isFavorite === true || input.isFavorite === 1 ? 1 : 0
  const sort = integer(input.sort, 0)
  if (id) {
    const existing = await first(c.env, 'SELECT id FROM bookmarks WHERE id = ? AND user_id = ?', id, userId)
    if (!existing) return { error: 'not found' }
    await run(c.env, `UPDATE bookmarks SET folder_id = ?, title = ?, url = ?, description = ?, note = ?, favicon = ?, icon_json = ?, sort = ?, is_favorite = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?`, folderId, title, url, description, note, favicon, icon, sort, favorite, id, userId)
    if (tagList) await saveTags(c, id, tagList)
    return { item: await loadBookmark(c, id, userId, true) }
  }
  const created = await c.env.DB.prepare(`INSERT INTO bookmarks (user_id, folder_id, title, url, description, note, favicon, icon_json, sort, is_favorite) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(userId, folderId, title, url, description, note, favicon, icon, sort, favorite).run()
  const bookmarkId = Number(created.meta.last_row_id)
  if (tagList) await saveTags(c, bookmarkId, tagList)
  return { item: await loadBookmark(c, bookmarkId, userId) }
}

bookmarks.post('/bookmarks', async c => {
  const result = await currentUserOrFailure(c)
  if (result.response) return result.response
  const input = await body<Record<string, unknown>>(c)
  if (!input) return badRequest(c)
  const saved = await createBookmark(c, result.user.id, input)
  return 'error' in saved ? badRequest(c, saved.error) : success(c, saved.item)
})

const updateBookmark = async (c: any) => {
  const result = await currentUserOrFailure(c)
  if (result.response) return result.response
  const id = integer(c.req.param('id'), -1); const input = await body<Record<string, unknown>>(c)
  if (id < 1 || !input) return badRequest(c)
  const existing = await first<Record<string, unknown>>(c.env, 'SELECT * FROM bookmarks WHERE id = ? AND user_id = ?', id, result.user.id)
  if (!existing) return notFound(c)
  const merged = { ...input, title: input.title ?? existing.title, url: input.url ?? existing.url, folderId: input.folderId === undefined ? existing.folder_id : input.folderId, description: input.description ?? existing.description, note: input.note ?? existing.note, favicon: input.favicon ?? existing.favicon, icon: input.icon ?? (() => { try { return JSON.parse(String(existing.icon_json)) } catch { return {} } })(), sort: input.sort ?? existing.sort, isFavorite: input.isFavorite ?? Boolean(Number(existing.is_favorite)) }
  const saved = await createBookmark(c, result.user.id, merged, id)
  return 'error' in saved ? badRequest(c, saved.error) : success(c, saved.item)
}
bookmarks.put('/bookmarks/:id', updateBookmark)
bookmarks.patch('/bookmarks/:id', updateBookmark)

bookmarks.delete('/bookmarks/:id', async c => {
  const result = await currentUserOrFailure(c)
  if (result.response) return result.response
  const id = integer(c.req.param('id'), -1)
  const found = await first(c.env, 'SELECT id FROM bookmarks WHERE id = ? AND user_id = ? AND deleted_at IS NULL', id, result.user.id)
  if (!found) return notFound(c)
  await run(c.env, "UPDATE bookmarks SET deleted_at = datetime('now'), updated_at = datetime('now') WHERE id = ? AND user_id = ?", id, result.user.id)
  return success(c)
})

bookmarks.post('/bookmarks/:id/restore', async c => {
  const result = await currentUserOrFailure(c)
  if (result.response) return result.response
  const id = integer(c.req.param('id'), -1)
  const found = await first(c.env, 'SELECT id FROM bookmarks WHERE id = ? AND user_id = ? AND deleted_at IS NOT NULL', id, result.user.id)
  if (!found) return notFound(c)
  await run(c.env, "UPDATE bookmarks SET deleted_at = NULL, updated_at = datetime('now') WHERE id = ? AND user_id = ?", id, result.user.id)
  return success(c, await loadBookmark(c, id, result.user.id))
})

bookmarks.get('/bookmark-folders', async c => {
  const result = await currentUserOrFailure(c)
  if (result.response) return result.response
  const rows = await all<Record<string, unknown>>(c.env, 'SELECT * FROM bookmark_folders WHERE user_id = ? AND deleted_at IS NULL ORDER BY sort, created_at', result.user.id)
  return success(c, { list: rows.map(row => ({ id: Number(row.id), name: row.name, description: row.description, sort: Number(row.sort), createTime: row.created_at, updateTime: row.updated_at })), count: rows.length })
})

bookmarks.post('/bookmark-folders', async c => {
  const result = await currentUserOrFailure(c)
  if (result.response) return result.response
  const input = await body<Record<string, unknown>>(c); const name = typeof input?.name === 'string' ? input.name.trim() : ''
  if (!name || name.length > 255) return badRequest(c, 'name is required')
  const created = await c.env.DB.prepare('INSERT INTO bookmark_folders (user_id, name, description, sort) VALUES (?, ?, ?, ?)').bind(result.user.id, name, String(input?.description ?? '').slice(0, 2000), integer(input?.sort)).run()
  const row = await first<Record<string, unknown>>(c.env, 'SELECT * FROM bookmark_folders WHERE id = ?', created.meta.last_row_id)
  return success(c, row)
})

const updateFolder = async (c: any) => {
  const result = await currentUserOrFailure(c)
  if (result.response) return result.response
  const id = integer(c.req.param('id'), -1); const input = await body<Record<string, unknown>>(c)
  if (id < 1 || !input || !await folderBelongs(c, id, result.user.id)) return notFound(c)
  if (input.name !== undefined && (typeof input.name !== 'string' || !input.name.trim() || input.name.length > 255)) return badRequest(c)
  await run(c.env, `UPDATE bookmark_folders SET name = COALESCE(?, name), description = COALESCE(?, description), sort = COALESCE(?, sort), updated_at = datetime('now') WHERE id = ? AND user_id = ?`, input.name === undefined ? null : input.name.trim(), input.description === undefined ? null : String(input.description).slice(0, 2000), input.sort === undefined ? null : integer(input.sort), id, result.user.id)
  return success(c, await first(c.env, 'SELECT * FROM bookmark_folders WHERE id = ?', id))
}
bookmarks.put('/bookmark-folders/:id', updateFolder)
bookmarks.patch('/bookmark-folders/:id', updateFolder)
bookmarks.delete('/bookmark-folders/:id', async c => {
  const result = await currentUserOrFailure(c)
  if (result.response) return result.response
  const id = integer(c.req.param('id'), -1)
  if (!await folderBelongs(c, id, result.user.id)) return notFound(c)
  await run(c.env, "UPDATE bookmark_folders SET deleted_at = datetime('now'), updated_at = datetime('now') WHERE id = ? AND user_id = ?", id, result.user.id)
  return success(c)
})

export default bookmarks
