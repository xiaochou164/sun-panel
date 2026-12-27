declare namespace Bookmark {
  interface Info {
    id?: number | string
    title: string
    name?: string
    url: string
    note?: string
    tags?: string[]
    favorite?: boolean
    isFavorite?: boolean
    archived?: boolean
    read?: boolean
    folderId?: number | string | null
    sort?: number
    cover?: string | null
    favicon?: string
    createdAt?: string
    updatedAt?: string
  }

  interface Folder {
    id: number | string
    title?: string
    name?: string
    description?: string
    sort?: number
  }

  /** A node returned by chrome.bookmarks.getTree(). */
  interface ChromeTreeNode {
    id: string
    parentId?: string
    type?: 'folder' | 'bookmark'
    title?: string
    url?: string
    dateAdded?: number
    dateLastUsed?: number
    dateGroupModified?: number
    index?: number
    children?: ChromeTreeNode[]
  }

  /** Backwards-compatible generic name for browser bookmark tree nodes. */
  type TreeNode = ChromeTreeNode

  interface SyncSummary {
    imported?: number
    skipped?: number
    updated?: number
    folders?: number
    bookmarks?: number
    [key: string]: unknown
  }

  interface ChromeTreeResponse {
    deviceId: string
    revision: number
    clientRevision: number
    tree: ChromeTreeNode | ChromeTreeNode[]
    roots?: ChromeTreeNode[]
    nodes?: ChromeTreeNode[]
  }

  interface ListData {
    list?: Info[]
    items?: Info[]
    bookmarks?: Info[]
  }

  interface FolderListData {
    list?: Folder[]
    items?: Folder[]
    folders?: Folder[]
  }

  interface TagListData {
    list?: string[] | Array<{ name?: string, tag?: string, count?: number }>
    items?: string[] | Array<{ name?: string, tag?: string, count?: number }>
    tags?: string[] | Array<{ name?: string, tag?: string, count?: number }>
  }

  interface ExportData {
    bookmarks?: Info[]
    folders?: Folder[]
    [key: string]: unknown
  }
}
