import { get, post } from '@/utils/request'

/** New webpage bookmark API. Paths are relative to the configured /api base URL. */
export function listBookmarks<T = Common.ListResponse<Bookmark.Info[]>>(params?: { folderId?: number | string, q?: string, tag?: string, favorite?: boolean, sort?: 'newest' | 'oldest' | 'updated' | 'title', limit?: number, offset?: number }) {
  return get<T>({ url: '/bookmarks', data: params })
}

/** Return the distinct tags used by webpage bookmarks. */
export function listBookmarkTags<T = Bookmark.TagListData>() {
  return get<T>({ url: '/bookmarks/tags' })
}

export function fetchBookmarkMetadata<T = { title: string, description: string, favicon: string }>(url: string) {
  return get<T>({ url: '/bookmarks/metadata', data: { url } })
}

/** Export webpage bookmarks as a JSON-compatible payload. */
export function exportBookmarks<T = Bookmark.ExportData>(format: 'json' | 'html' | 'csv' = 'json') {
  return get<T>({ url: '/bookmarks/export', data: format === 'json' ? undefined : { format } })
}

/** Import a previously exported webpage bookmark payload. */
export function importBookmarks<T = unknown>(payload: unknown, conflict: 'skip' | 'update' | 'duplicate' = 'skip') {
  return post<T>({ url: `/bookmarks/import?conflict=${conflict}`, data: payload })
}

export function listBookmarkFolders<T = Common.ListResponse<Bookmark.Folder[]>>() {
  return get<T>({ url: '/bookmark-folders' })
}

export function createBookmarkFolder<T = Bookmark.Folder>(payload: { name: string, description?: string, sort?: number }) {
  return post<T>({ url: '/bookmark-folders', data: payload })
}

function toApiPayload(input: Partial<Bookmark.Info>) {
  return {
    ...input,
    isFavorite: input.favorite ?? input.isFavorite,
    favicon: input.cover,
  }
}

export function saveBookmark<T = Bookmark.Info>(bookmark: Bookmark.Info) {
  return post<T>({ url: '/bookmarks', data: toApiPayload(bookmark) })
}

export function updateBookmark<T = Bookmark.Info>(id: number | string, patch: Partial<Bookmark.Info>) {
  return post<T>({ url: `/bookmarks/${encodeURIComponent(String(id))}`, method: 'PATCH', data: toApiPayload(patch) })
}

export function deleteBookmark<T = unknown>(id: number | string) {
  return post<T>({ url: `/bookmarks/${encodeURIComponent(String(id))}`, method: 'DELETE' })
}

export function updateBookmarkFolder<T = Bookmark.Folder>(id: number | string, patch: { name?: string, description?: string, sort?: number }) {
  return post<T>({ url: `/bookmark-folders/${encodeURIComponent(String(id))}`, method: 'PATCH', data: patch })
}

export function deleteBookmarkFolder<T = unknown>(id: number | string) {
  return post<T>({ url: `/bookmark-folders/${encodeURIComponent(String(id))}`, method: 'DELETE' })
}

export function getChromeBookmarkTree<T = Bookmark.ChromeTreeResponse>(params?: { deviceId?: string }) {
  return get<T>({ url: '/bookmarks/tree', data: params })
}

export function syncChromeBookmarkTree<T = Bookmark.ChromeTreeResponse>(payload: { deviceId: string, clientRevision?: number, tree: Bookmark.ChromeTreeNode }) {
  return post<T>({ url: '/bookmarks/tree', data: payload })
}

export function bookmarkToPanelItem(bookmark: Bookmark.Info, folderId?: number | string | null): Panel.ItemInfo {
  const id = bookmark.id == null ? undefined : Number(bookmark.id)
  const normalizedFolderId = bookmark.folderId ?? folderId
  const favorite = Boolean(bookmark.favorite ?? bookmark.isFavorite)
  const cover = bookmark.cover || bookmark.favicon || null
  return {
    id,
    title: bookmark.title || bookmark.name || bookmark.url,
    url: bookmark.url,
    note: bookmark.note || '',
    description: bookmark.note || '',
    tags: bookmark.tags || [],
    favorite,
    pinned: favorite,
    archived: Boolean(bookmark.archived),
    read: Boolean(bookmark.read),
    folderId: normalizedFolderId,
    itemIconGroupId: normalizedFolderId == null ? undefined : Number(normalizedFolderId),
    cover,
    icon: cover ? { itemType: 2, src: cover } : null,
    bookmarkSource: true,
    bookmarkId: bookmark.id,
    openMethod: 2,
    extraLinks: [],
  }
}
