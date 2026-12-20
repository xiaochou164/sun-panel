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
}
