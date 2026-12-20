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

function validBookmarkUrl(value: string) {
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  }
  catch { return false }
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
async function tagSummary(c: any) {
  const result = await currentUserOrFailure(c)
  if (result.response) return result.response
  const rows = await all<Record<string, unknown>>(c.env, `SELECT bt.tag, COUNT(*) AS count
    FROM bookmark_tags bt JOIN bookmarks b ON b.id = bt.bookmark_id
    WHERE b.user_id = ? AND b.deleted_at IS NULL GROUP BY bt.tag ORDER BY tag`, result.user.id)
  return success(c, { list: rows.map(row => ({ tag: String(row.tag), count: Number(row.count) })), count: rows.length })
}
bookmarks.get('/bookmarks/tags/summary', tagSummary)
bookmarks.get('/bookmarks/tags', tagSummary)
bookmarks.get('/bookmarks/tags/list', tagSummary)

// Rename/delete operate only on tags belonging to the authenticated user's bookmarks.
bookmarks.patch('/bookmarks/tags/:tag', async c => {
  const result = await currentUserOrFailure(c)
  if (result.response) return result.response
  const oldTag = c.req.param('tag').trim(); const input = await body<Record<string, unknown>>(c)
  const newTag = typeof input?.name === 'string' ? input.name.trim() : typeof input?.tag === 'string' ? input.tag.trim() : ''
  if (!oldTag || !newTag || newTag.length > 80) return badRequest(c, 'name is required')
  const found = await first(c.env, `SELECT 1 FROM bookmark_tags bt JOIN bookmarks b ON b.id = bt.bookmark_id WHERE b.user_id = ? AND b.deleted_at IS NULL AND bt.tag = ?`, result.user.id, oldTag)
  if (!found) return notFound(c)
  // INSERT OR IGNORE then delete makes a rename safe when the destination already exists.
  await run(c.env, `INSERT OR IGNORE INTO bookmark_tags (bookmark_id, tag) SELECT bt.bookmark_id, ? FROM bookmark_tags bt JOIN bookmarks b ON b.id = bt.bookmark_id WHERE b.user_id = ? AND b.deleted_at IS NULL AND bt.tag = ?`, newTag, result.user.id, oldTag)
  await run(c.env, `DELETE FROM bookmark_tags WHERE tag = ? AND bookmark_id IN (SELECT b.id FROM bookmarks b WHERE b.user_id = ? AND b.deleted_at IS NULL)`, oldTag, result.user.id)
  return tagSummary(c)
})
bookmarks.put('/bookmarks/tags/:tag', async c => {
  const result = await currentUserOrFailure(c); if (result.response) return result.response
  const oldTag = c.req.param('tag').trim(); const input = await body<Record<string, unknown>>(c)
  const newTag = typeof input?.name === 'string' ? input.name.trim() : typeof input?.tag === 'string' ? input.tag.trim() : ''
  if (!oldTag || !newTag || newTag.length > 80) return badRequest(c, 'name is required')
  const found = await first(c.env, `SELECT 1 FROM bookmark_tags bt JOIN bookmarks b ON b.id = bt.bookmark_id WHERE b.user_id = ? AND b.deleted_at IS NULL AND bt.tag = ?`, result.user.id, oldTag)
  if (!found) return notFound(c)
  await run(c.env, `INSERT OR IGNORE INTO bookmark_tags (bookmark_id, tag) SELECT bt.bookmark_id, ? FROM bookmark_tags bt JOIN bookmarks b ON b.id = bt.bookmark_id WHERE b.user_id = ? AND b.deleted_at IS NULL AND bt.tag = ?`, newTag, result.user.id, oldTag)
  await run(c.env, `DELETE FROM bookmark_tags WHERE tag = ? AND bookmark_id IN (SELECT b.id FROM bookmarks b WHERE b.user_id = ? AND b.deleted_at IS NULL)`, oldTag, result.user.id)
  return tagSummary(c)
})
bookmarks.delete('/bookmarks/tags/:tag', async c => {
  const result = await currentUserOrFailure(c); if (result.response) return result.response
  const tag = c.req.param('tag').trim()
  const deleted = await run(c.env, `DELETE FROM bookmark_tags WHERE tag = ? AND bookmark_id IN (SELECT id FROM bookmarks WHERE user_id = ? AND deleted_at IS NULL)`, tag, result.user.id)
  if (!deleted.meta.changes) return notFound(c)
  return success(c)
})

bookmarks.get('/bookmarks', async c => {
  const result = await currentUserOrFailure(c)
  if (result.response) return result.response
  const includeDeleted = c.req.query('includeDeleted') === '1' || c.req.query('includeDeleted') === 'true'
  const folderId = c.req.query('folderId')
  const tag = c.req.query('tag')?.trim()
  const query = c.req.query('q')?.trim()
  const limit = Math.min(Math.max(integer(c.req.query('limit'), 100), 1), 200)
  const offset = Math.max(integer(c.req.query('offset'), 0), 0)
  const clauses = ['b.user_id = ?']; const args: unknown[] = [result.user.id]
  if (!includeDeleted) clauses.push('b.deleted_at IS NULL')
  if (folderId !== undefined) { const id = integer(folderId, -1); if (id < 0) return badRequest(c, 'folderId must be an integer'); clauses.push('b.folder_id = ?'); args.push(id) }
  if (tag) { clauses.push('EXISTS (SELECT 1 FROM bookmark_tags bt2 WHERE bt2.bookmark_id = b.id AND bt2.tag = ?)'); args.push(tag) }
  if (query) {
    const like = `%${query}%`
    clauses.push('(b.title LIKE ? OR b.url LIKE ? OR b.description LIKE ? OR b.note LIKE ? OR EXISTS (SELECT 1 FROM bookmark_tags bt3 WHERE bt3.bookmark_id = b.id AND bt3.tag LIKE ?))')
    args.push(like, like, like, like, like)
  }
  const rows = await all<Record<string, unknown>>(c.env, `SELECT b.* FROM bookmarks b WHERE ${clauses.join(' AND ')} ORDER BY b.sort, b.created_at, b.id LIMIT ? OFFSET ?`, ...args, limit, offset)
  const list = await Promise.all(rows.map(row => loadBookmark(c, Number(row.id), result.user.id, includeDeleted)))
  const countRow = await first<Record<string, unknown>>(c.env, `SELECT COUNT(*) AS count FROM bookmarks b WHERE ${clauses.join(' AND ')}`, ...args)
  const legacy = c.req.query('legacy') === '1' ? await all(c.env, 'SELECT * FROM bookmark_legacy_webpage_items WHERE user_id = ? AND deleted_at IS NULL ORDER BY created_at', result.user.id) : []
  return success(c, { list: list.filter(Boolean), count: Number(countRow?.count ?? 0), limit, offset, legacy })
})

function htmlEscape(value: unknown) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
function htmlUnescape(value: string) {
  return value.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
}
function netscapeExport(items: any[], folders: any[]) {
  const names = new Map(folders.map(folder => [Number(folder.id), String(folder.name ?? '')]))
  const grouped = new Map<string, any[]>()
  for (const item of items) { const key = names.get(Number(item.folderId)) ?? ''; if (!grouped.has(key)) grouped.set(key, []); grouped.get(key)!.push(item) }
  let out = '<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">\n<TITLE>Bookmarks</TITLE>\n<H1>Bookmarks</H1>\n<DL><p>\n'
  for (const [folder, rows] of grouped) { if (folder) out += `<DT><H3>${htmlEscape(folder)}</H3>\n<DL><p>\n`; for (const item of rows) out += `<DT><A HREF="${htmlEscape(item.url)}"${item.tags?.length ? ` TAGS="${htmlEscape(item.tags.join(','))}"` : ''}>${htmlEscape(item.title)}</A>\n`; if (folder) out += '</DL><p>\n' }
  return out + '</DL><p>\n'
}

bookmarks.get('/bookmarks/export', async c => {
  const result = await currentUserOrFailure(c); if (result.response) return result.response
  const rows = await all<Record<string, unknown>>(c.env, 'SELECT * FROM bookmarks WHERE user_id = ? AND deleted_at IS NULL ORDER BY sort, created_at', result.user.id)
  const items = (await Promise.all(rows.map(row => loadBookmark(c, Number(row.id), result.user.id)))).filter(Boolean)
  const folders = await all<Record<string, unknown>>(c.env, 'SELECT * FROM bookmark_folders WHERE user_id = ? AND deleted_at IS NULL ORDER BY sort, created_at', result.user.id)
  const folderList = folders.map(row => ({ id: Number(row.id), name: String(row.name), description: String(row.description ?? ''), sort: Number(row.sort ?? 0) }))
  const format = (c.req.query('format') ?? 'json').toLowerCase()
  if (format === 'netscape' || format === 'html') return success(c, { format: 'netscape', content: netscapeExport(items, folderList) })
  return success(c, { version: 1, folders: folderList, bookmarks: items })
})

bookmarks.post('/bookmarks/import', async c => {
  const result = await currentUserOrFailure(c); if (result.response) return result.response
  const raw = await c.req.text(); let payload: any
  try { payload = JSON.parse(raw) } catch { payload = raw }
  let entries: any[] = []; let folders: any[] = []
  if (typeof payload === 'string' && /NETSCAPE-Bookmark-file|<A\s/i.test(payload)) {
    let currentFolder: string | undefined
    const folderByName = new Map<string, number>()
    const anchor = /<H3[^>]*>([\s\S]*?)<\/H3>|<A\s+([^>]*?)HREF=["']([^"']+)["']([^>]*)>([\s\S]*?)<\/A>/gi; let match: RegExpExecArray | null
    while ((match = anchor.exec(payload))) {
      if (match[1] !== undefined) { currentFolder = htmlUnescape(match[1].replace(/<[^>]+>/g, '').trim()); continue }
      const attrs = `${match[2] ?? ''} ${match[4] ?? ''}`; const title = htmlUnescape(match[5].replace(/<[^>]+>/g, '').trim()); const url = htmlUnescape(match[3]); const tagMatch = attrs.match(/TAGS=["']([^"']*)["']/i)
      entries.push({ title, url, tags: tagMatch ? tagMatch[1].split(',') : [], folderName: currentFolder })
    }
  } else {
    entries = Array.isArray(payload) ? payload : payload?.bookmarks ?? payload?.items ?? payload?.list ?? []; folders = Array.isArray(payload?.folders) ? payload.folders : []
  }
  if (!Array.isArray(entries)) return badRequest(c, 'bookmarks must be an array')
  const folderIds = new Map<string, number>()
  for (const folder of folders) { const name = String(folder?.name ?? folder?.title ?? '').trim(); if (!name) continue; const existing = await first<Record<string, unknown>>(c.env, 'SELECT id FROM bookmark_folders WHERE user_id = ? AND name = ? AND deleted_at IS NULL', result.user.id, name); const id = existing ? Number(existing.id) : Number((await c.env.DB.prepare('INSERT INTO bookmark_folders (user_id, name, description, sort) VALUES (?, ?, ?, ?)').bind(result.user.id, name, String(folder.description ?? ''), integer(folder.sort)).run()).meta.last_row_id); folderIds.set(name, id) }
  let imported = 0
  let skipped = 0
  let failed = 0
  const errors: string[] = []
  for (const entry of entries.slice(0, 10000)) {
    if (!entry || typeof entry.url !== 'string' || !entry.url.trim()) { failed++; continue }
    const folderName = String(entry.folderName ?? entry.folder ?? entry.category ?? '').trim()
    const input: Record<string, unknown> = { ...entry, title: entry.title ?? entry.name ?? entry.url, tags: entry.tags ?? [], folderId: entry.folderId ?? folderIds.get(folderName) }
    if (folderName && !folderIds.has(folderName)) {
      const made = await c.env.DB.prepare('INSERT INTO bookmark_folders (user_id, name) VALUES (?, ?)').bind(result.user.id, folderName).run()
      folderIds.set(folderName, Number(made.meta.last_row_id)); input.folderId = folderIds.get(folderName)
    }
    const existing = await first(c.env, 'SELECT id FROM bookmarks WHERE user_id = ? AND url = ? AND ((folder_id = ?) OR (folder_id IS NULL AND ? IS NULL)) AND deleted_at IS NULL', result.user.id, String(input.url).trim(), input.folderId ?? null, input.folderId ?? null)
    if (existing) { skipped++; continue }
    const saved = await createBookmark(c, result.user.id, input)
    if (!('error' in saved)) imported++
    else { failed++; if (errors.length < 20) errors.push(String(saved.error)) }
  }
  return success(c, { imported, skipped, failed, errors, count: imported })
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
  if (!title || title.length > 255 || !url || url.length > 2000 || !validBookmarkUrl(url)) return { error: 'title and a valid http(s) url are required' }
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
