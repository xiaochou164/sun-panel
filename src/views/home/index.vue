<script setup lang="ts">
import { VueDraggable } from 'vue-draggable-plus'
import { NBackTop, NButton, NDropdown, NInput, NModal, NSkeleton, NSpin, useDialog, useMessage } from 'naive-ui'
import { computed, h, nextTick, onBeforeUnmount, onMounted, onUnmounted, ref, watch } from 'vue'
import { AppIcon, AppStarter, BookmarkRow, EditItem } from './components'
import { Clock, SearchBox, SystemMonitor } from '@/components/deskModule'
import { LineIcon } from '@/components/common'
import { deletes, edit as editItemApi, getListByGroupId, saveSort } from '@/api/panel/itemIcon'
import { edit as editGroupApi, getList as getGroupList } from '@/api/panel/itemIconGroup'

import { bookmarkToPanelItem, createBookmarkFolder, deleteBookmark, deleteBookmarkFolder, exportBookmarks, importBookmarks, listBookmarkFolders, listBookmarkTags, listBookmarks, updateBookmark, updateBookmarkFolder } from '@/api/bookmarks'
import { setTitle, updateLocalUserInfo } from '@/utils/cmn'
import { useAppStore, useAuthStore, usePanelState } from '@/store'
import { PanelPanelConfigStyleEnum, PanelStateNetworkModeEnum } from '@/enums'
import { VisitMode } from '@/enums/auth'
import { router } from '@/router'
import { t } from '@/locales'
import { useTheme } from '@/hooks/useTheme'

interface ItemGroup extends Panel.ItemIconGroup {
  sortStatus?: boolean
  items?: Panel.ItemInfo[]
}

const ms = useMessage()
const dialog = useDialog()
const panelState = usePanelState()
const authStore = useAuthStore()
const appStore = useAppStore()
const { isDark } = useTheme()

const scrollContainerRef = ref<HTMLElement | undefined>(undefined)

const editItemInfoShow = ref<boolean>(false)
const editItemInfoData = ref<Panel.ItemInfo | null>(null)
const currentAddItenIconGroupId = ref<number | undefined>()
const windowShow = ref<boolean>(false)
const windowSrc = ref<string>('')
const windowTitle = ref<string>('')
const windowIframeIsLoad = ref<boolean>(true)

const dropdownMenuX = ref(0)
const dropdownMenuY = ref(0)
const dropdownShow = ref(false)
const currentRightSelectItem = ref<Panel.ItemInfo | null>(null)

const settingModalShow = ref(false)

const items = ref<ItemGroup[]>([])
const searchTerm = ref('')
const viewMode = ref<Panel.GroupType>('website')
const bookmarkTags = ref<string[]>([])
const selectedBookmarkTag = ref('')
const selectedBookmarkFolder = ref('')
const bookmarkFavoriteOnly = ref(false)
const bookmarkSort = ref<'default' | 'newest' | 'oldest' | 'title'>('default')
const bookmarkImportInput = ref<HTMLInputElement | null>(null)
const bookmarkImporting = ref(false)
const bookmarkImportConflict = ref<'skip' | 'update' | 'duplicate'>('skip')

const renameModalShow = ref(false)
const renameTitle = ref('')
const renameGroup = ref<ItemGroup | null>(null)
const renameSaving = ref(false)

const COLLAPSE_KEY = 'homeGroupCollapseState'
const collapsedMap = ref<Record<number, boolean>>({})
const activeGroupId = ref<number | null>(null)

const isLoggedIn = computed(() => authStore.visitMode === VisitMode.VISIT_MODE_LOGIN)
const cleanCanvas = computed(() => Boolean(panelState.panelConfig.cleanCanvas))
const maskOpacity = computed(() => {
  const cfg = panelState.panelConfig
  const fallback = cfg.backgroundMaskNumber
  const value = isDark.value ? (cfg.backgroundMaskDark ?? fallback ?? 0.6) : (cfg.backgroundMaskLight ?? fallback ?? 0.35)
  const numeric = Number(value)
  return Number.isFinite(numeric) ? Math.min(1, Math.max(0, numeric)) : 0.4
})

const websiteGroups = computed(() => items.value.filter(group => (group.groupType ?? 'website') === 'website'))
const webpageGroups = computed(() => items.value.filter(group => group.groupType === 'webpage'))

function matchItem(item: Panel.ItemInfo, keyword: string) {
  const haystacks = [
    item.title,
    item.url,
    item.lanUrl,
    item.description,
    item.note,
    ...(item.extraLinks ?? []).map(link => `${link.title} ${link.url}`),
  ]
  return haystacks.some(value => value?.toLowerCase().includes(keyword))
}

const filterGroups = computed<ItemGroup[]>(() => {
  const source = viewMode.value === 'website' ? websiteGroups.value : webpageGroups.value
  const keyword = searchTerm.value.trim().toLowerCase()
  const tag = selectedBookmarkTag.value
  const folder = selectedBookmarkFolder.value
  const scopedSource = folder ? source.filter(group => String(group.id) === folder) : source
  if (!keyword && !tag && !bookmarkFavoriteOnly.value && bookmarkSort.value === 'default')
    return scopedSource
  return scopedSource
    .map(group => ({ ...group, items: (group.items ?? []).filter(item => {
      const matchesKeyword = !keyword || matchItem(item, keyword)
      const matchesTag = !tag || (item.tags ?? []).some(itemTag => itemTag === tag)
      const matchesFavorite = !bookmarkFavoriteOnly.value || Boolean(item.favorite || item.pinned)
      return matchesKeyword && matchesTag && matchesFavorite
    }).sort((a, b) => {
      if (bookmarkSort.value === 'title')
        return String(a.title || '').localeCompare(String(b.title || ''), 'zh-CN')
      const aTime = new Date(a.updateTime || a.createTime || 0).getTime()
      const bTime = new Date(b.updateTime || b.createTime || 0).getTime()
      return bookmarkSort.value === 'oldest' ? aTime - bTime : bTime - aTime
    }) }))
    .filter(group => (group.items ?? []).length > 0)
})

const modeWebsiteCount = computed(() => websiteGroups.value.reduce((sum, g) => sum + (g.items?.length ?? 0), 0))
const modeWebpageCount = computed(() => webpageGroups.value.reduce((sum, g) => sum + (g.items?.length ?? 0), 0))

const allCollapsed = computed(() => filterGroups.value.length > 0 && filterGroups.value.every(group => collapsedMap.value[group.id as number]))

function isCollapsed(group: ItemGroup) {
  return Boolean(collapsedMap.value[group.id as number])
}

function toggleCollapse(group: ItemGroup) {
  const id = group.id as number
  collapsedMap.value[id] = !collapsedMap.value[id]
  persistCollapse()
}

function toggleAllCollapse() {
  const next = !allCollapsed.value
  const map: Record<number, boolean> = {}
  for (const group of items.value)
    map[group.id as number] = next
  collapsedMap.value = map
  persistCollapse()
}

function persistCollapse() {
  try {
    localStorage.setItem(COLLAPSE_KEY, JSON.stringify(collapsedMap.value))
  }
  catch { /* ignore quota errors */ }
}

function loadCollapse() {
  try {
    const raw = localStorage.getItem(COLLAPSE_KEY)
    if (raw)
      collapsedMap.value = JSON.parse(raw) ?? {}
  }
  catch { collapsedMap.value = {} }
}

function openPage(openMethod: number, url: string, title?: string) {
  switch (openMethod) {
    case 1:
      window.location.href = url
      break
    case 2:
      window.open(url)
      break
    case 3:
      windowShow.value = true
      windowSrc.value = url
      windowTitle.value = title || url
      windowIframeIsLoad.value = true
      break
    default:
      break
  }
}

function resolveUrl(item: Panel.ItemInfo, mode?: PanelStateNetworkModeEnum) {
  const network = mode ?? (panelState.networkMode as PanelStateNetworkModeEnum)
  if (network === PanelStateNetworkModeEnum.lan)
    return item.lanUrl || item.url
  return item.url || item.lanUrl || ''
}

function handleItemClick(item: Panel.ItemInfo, event?: MouseEvent) {
  if (event && (event.ctrlKey || event.metaKey)) {
    const url = resolveUrl(item)
    if (url)
      window.open(url)
    return
  }
  const url = resolveUrl(item)
  if (!url)
    return
  openPage(item.openMethod, url, item.title)
}

async function copyText(text: string) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
    }
    else {
      const ta = document.createElement('textarea')
      ta.value = text
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      ta.remove()
    }
    ms.success(t('ange.common.copied'))
  }
  catch {
    ms.error(t('ange.common.copyFailed'))
  }
}

function getBookmarkArray(data: Bookmark.ListData | Bookmark.Info[] | undefined): Bookmark.Info[] {
  if (Array.isArray(data))
    return data
  return data?.list ?? data?.items ?? data?.bookmarks ?? []
}

function getFolderArray(data: Bookmark.FolderListData | Bookmark.Folder[] | undefined): Bookmark.Folder[] {
  if (Array.isArray(data))
    return data
  return data?.list ?? data?.items ?? data?.folders ?? []
}

async function handleBookmarkExport(format: 'json' | 'html' | 'csv' = 'json') {
  try {
    const response = await exportBookmarks(format)
    if (response.code !== 0)
      throw new Error(response.msg)
    const isText = format === 'html' || format === 'csv'
    const content = isText ? String((response.data as any)?.content ?? '') : JSON.stringify(response.data ?? {}, null, 2)
    const blob = new Blob([content], { type: format === 'html' ? 'text/html;charset=utf-8' : format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `sun-panel-bookmarks-${new Date().toISOString().slice(0, 10)}.${format}`
    link.click()
    URL.revokeObjectURL(url)
    ms.success('收藏已导出')
  }
  catch {
    ms.error('收藏导出失败')
  }
}

function openBookmarkImport() {
  bookmarkImportInput.value?.click()
}

async function handleBookmarkImport(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file)
    return
  bookmarkImporting.value = true
  try {
    const text = await file.text()
    const isTextPayload = /\.(html?|csv)$/i.test(file.name) || file.type.includes('html') || file.type.includes('csv')
    const payload = isTextPayload ? text : JSON.parse(text)
    const response = await importBookmarks(payload, bookmarkImportConflict.value)
    if (response.code !== 0)
      throw new Error(response.msg)
    const stats = response.data as { imported?: number, skipped?: number, failed?: number } | undefined
    const summary = stats && (stats.imported != null || stats.skipped != null || stats.failed != null)
      ? `已导入 ${stats.imported ?? 0}，跳过 ${stats.skipped ?? 0}，失败 ${stats.failed ?? 0}`
      : '收藏已导入'
    ms.success(summary)
    await getList()
    await loadBookmarkTags()
  }
  catch {
    ms.error('收藏导入失败，请选择有效的 JSON、HTML 或 CSV 文件')
  }
  finally {
    bookmarkImporting.value = false
  }
}

function getTagArray(data: Bookmark.TagListData | string[] | undefined): string[] {
  if (Array.isArray(data))
    return data.filter(Boolean).map(String)
  const values = data?.list ?? data?.items ?? data?.tags ?? []
  return values.map(value => typeof value === 'string' ? value : (value.name || value.tag || '')).filter(Boolean)
}

async function loadBookmarkTags() {
  try {
    const response = await listBookmarkTags()
    if (response.code === 0)
      bookmarkTags.value = getTagArray(response.data)
  }
  catch { /* tags API is optional during rollout */ }
}

async function loadWebpageBookmarks(fallbackGroups: ItemGroup[]) {
  try {
    // Keep these reads same-origin, but forward the current session token.
    // Without the header the compatibility API correctly returns an empty
    // public view, even when the user is already logged in.
    const headers: Record<string, string> = {}
    if (authStore.token) {
      headers.Authorization = `Bearer ${authStore.token}`
      headers.token = authStore.token
    }
    const [folderResponse, bookmarkResponse] = await Promise.all([
      fetch(`/api/bookmark-folders?limit=200&_=${Date.now()}`, { cache: 'no-store', headers }).then(response => response.json()),
      fetch(`/api/bookmarks?limit=200&_=${Date.now()}`, { cache: 'no-store', headers }).then(response => response.json()),
    ])
    if (folderResponse.code !== 0 || bookmarkResponse.code !== 0)
      return
    const folders = getFolderArray(folderResponse.data)
    const bookmarks = getBookmarkArray(bookmarkResponse.data)
    const fallbackById = new Map(fallbackGroups.map(group => [String(group.id), group]))
    const groups = folders.map((folder, index) => {
      const legacy = fallbackById.get(String(folder.id))
      return {
        ...(legacy ?? {}),
        id: Number(folder.id),
        title: folder.title || folder.name || String(folder.id),
        groupType: 'webpage' as const,
        sort: folder.sort ?? index + 1,
        items: bookmarks
          .filter(bookmark => String(bookmark.folderId ?? '') === String(folder.id))
          .map(bookmark => bookmarkToPanelItem(bookmark, folder.id)),
      }
    })
    const ungrouped = bookmarks.filter(bookmark => bookmark.folderId == null)
    if (ungrouped.length)
      groups.push({ id: -1, title: '未分类', groupType: 'webpage', sort: Number.MAX_SAFE_INTEGER, items: ungrouped.map(bookmark => bookmarkToPanelItem(bookmark)) })
    items.value = [...items.value.filter(group => (group.groupType ?? 'website') !== 'webpage'), ...groups]
  }
  catch {
    // The new API is optional during rollout; retain the itemIcon webpage fallback.
  }
}

async function getList() {
  await getGroupList<Common.ListResponse<ItemGroup[]>>().then(({ code, data }) => {
    if (code === 0) {
      items.value = data.list.map(group => ({ ...group, items: group.items }))
      for (const group of items.value) {
        if (group.id && group.groupType !== 'webpage')
          updateItemIconGroupByNet(group.id)
      }
      void loadWebpageBookmarks(items.value.filter(group => group.groupType === 'webpage'))
      void loadBookmarkTags()
    }
  })
}

function updateItemIconGroupByNet(itemIconGroupId: number) {
  getListByGroupId<Common.ListResponse<Panel.ItemInfo[]>>(itemIconGroupId).then((res) => {
    if (res.code === 0) {
      const group = items.value.find(g => g.id === itemIconGroupId)
      if (group)
        group.items = res.data.list
    }
  })
}

function patchItemLocal(updated: Panel.ItemInfo) {
  for (const group of items.value) {
    const index = group.items?.findIndex(item => item.id === updated.id) ?? -1
    if (index !== undefined && index >= 0 && group.items) {
      group.items[index] = updated
      return
    }
  }
}

async function togglePin(item: Panel.ItemInfo) {
  try {
    if (viewMode.value === 'webpage' && item.bookmarkSource && item.bookmarkId != null) {
      const nextFavorite = !Boolean(item.favorite ?? item.pinned)
      const res = await updateBookmark(item.bookmarkId, { favorite: nextFavorite })
      if (res.code === 0) {
        item.favorite = nextFavorite
        item.pinned = nextFavorite
        ms.success(t('common.saveSuccess'))
      }
      else { ms.error(`${t('common.saveFail')}:${res.msg}`) }
      return
    }
    const res = await editItemApi<Panel.ItemInfo>({ ...item, pinned: !item.pinned })
    if (res.code === 0) {
      patchItemLocal(res.data)
      ms.success(t('common.saveSuccess'))
    }
    else { ms.error(`${t('common.saveFail')}:${res.msg}`) }
  }
  catch { ms.error(t('common.networkError')) }
}

function moveToGroup(item: Panel.ItemInfo, groupId: number) {
  if (item.itemIconGroupId === groupId)
    return
  if (item.bookmarkSource && item.bookmarkId != null) {
    updateBookmark(item.bookmarkId, { folderId: groupId }).then(({ code, msg }) => {
      if (code === 0) {
        ms.success(t('common.editSuccess'))
        getList()
      }
      else {
        ms.error(`${t('common.editFail')}:${msg}`)
      }
    })
    return
  }
  editItemApi<Panel.ItemInfo>({ ...item, itemIconGroupId: groupId }).then(({ code, msg }) => {
    if (code === 0) {
      ms.success(t('common.editSuccess'))
      getList()
    }
    else {
      ms.error(`${t('common.editFail')}:${msg}`)
    }
  })
}

function buildContextOptions() {
  const item = currentRightSelectItem.value
  if (!item)
    return []
  const options: any[] = []
  const primaryLabel = panelState.panelConfig.networkLabelPrimary || t('ange.home.linkPrimary')
  const secondaryLabel = panelState.panelConfig.networkLabelSecondary || t('ange.home.linkSecondary')

  const linkSection: any[] = []
  if (item.url)
    linkSection.push({ label: `${t('ange.home.open')} · ${primaryLabel}`, key: 'open:url' })
  if (item.lanUrl)
    linkSection.push({ label: `${t('ange.home.open')} · ${secondaryLabel}`, key: 'open:lanUrl' })
  ;(item.extraLinks ?? []).forEach((link, index) => {
    if (link.url)
      linkSection.push({ label: `${t('ange.home.open')} · ${link.title || t('ange.home.linkExtra', { index: index + 1 })}`, key: `open:extra:${index}` })
  })
  if (linkSection.length)
    options.push({ label: t('ange.home.sectionOpen'), key: 'sec-open', children: linkSection })

  const copySection: any[] = []
  if (item.url)
    copySection.push({ label: `${t('common.copy')} · ${primaryLabel}`, key: 'copy:url' })
  if (item.lanUrl)
    copySection.push({ label: `${t('common.copy')} · ${secondaryLabel}`, key: 'copy:lanUrl' })
  ;(item.extraLinks ?? []).forEach((link, index) => {
    if (link.url)
      copySection.push({ label: `${t('common.copy')} · ${link.title || t('ange.home.linkExtra', { index: index + 1 })}`, key: `copy:extra:${index}` })
  })
  if (copySection.length)
    options.push({ label: t('ange.home.sectionCopy'), key: 'sec-copy', children: copySection })

  const others = items.value.filter(group => group.id !== item.itemIconGroupId)
  if (others.length) {
    options.push({
      label: t('ange.home.moveToGroup'),
      key: 'sec-move',
      children: others.map(group => ({ label: group.title ?? String(group.id), key: `move:${group.id}` })),
    })
  }

  if (isLoggedIn.value) {
    options.push({ type: 'divider', key: 'd1' })
    options.push({ label: t('common.edit'), key: 'edit' })
    options.push({ label: t('common.delete'), key: 'delete' })
  }
  return options
}

function getLinkValue(item: Panel.ItemInfo, key: string) {
  if (key === 'url')
    return item.url
  if (key === 'lanUrl')
    return item.lanUrl ?? ''
  if (key.startsWith('extra:')) {
    const index = Number(key.slice(6))
    return item.extraLinks?.[index]?.url ?? ''
  }
  return ''
}

function handleRightMenuSelect(key: string | number) {
  dropdownShow.value = false
  const item = currentRightSelectItem.value
  if (!item)
    return
  const keyStr = String(key)
  if (keyStr.startsWith('open:')) {
    const value = getLinkValue(item, keyStr.slice(5))
    if (value)
      openPage(item.openMethod, value, item.title)
    return
  }
  if (keyStr.startsWith('copy:')) {
    const value = getLinkValue(item, keyStr.slice(5))
    if (value)
      copyText(value)
    return
  }
  if (keyStr.startsWith('move:')) {
    moveToGroup(item, Number(keyStr.slice(5)))
    return
  }
  switch (keyStr) {
    case 'edit':
      handleEditItem({ ...item })
      break
    case 'delete':
      dialog.warning({
        title: t('common.warning'),
        content: t('common.deleteConfirmByName', { name: item.title }),
        positiveText: t('common.confirm'),
        negativeText: t('common.cancel'),
        onPositiveClick: () => {
          const request = item.bookmarkSource && item.bookmarkId != null
            ? deleteBookmark(item.bookmarkId)
            : deletes([item.id as number])
          request.then(({ code, msg }) => {
            if (code === 0) {
              ms.success(t('common.deleteSuccess'))
              getList()
            }
            else {
              ms.error(`${t('common.deleteFail')}:${msg}`)
            }
          })
        },
      })
      break
  }
}

function handleContextMenu(event: MouseEvent, item: Panel.ItemInfo) {
  event.preventDefault()
  currentRightSelectItem.value = item
  dropdownShow.value = false
  nextTick().then(() => {
    dropdownShow.value = true
    dropdownMenuX.value = event.clientX
    dropdownMenuY.value = event.clientY
  })
}

function onClickoutside() {
  dropdownShow.value = false
}

function handleEditSuccess() {
  getList()
}

function handleEditItem(item: Panel.ItemInfo) {
  editItemInfoData.value = item
  editItemInfoShow.value = true
  currentAddItenIconGroupId.value = undefined
}

function handleAddItem(itemIconGroupId?: number) {
  editItemInfoData.value = null
  editItemInfoShow.value = true
  currentAddItenIconGroupId.value = itemIconGroupId
}

async function createBookmarkFolderFromToolbar() {
  const name = window.prompt('请输入文件夹名称')?.trim()
  if (!name)
    return
  try {
    const response = await createBookmarkFolder({ name })
    if (response.code !== 0)
      throw new Error(response.msg)
    ms.success('文件夹已创建')
    await getList()
  }
  catch { ms.error('文件夹创建失败') }
}

async function removeBookmarkFolder(group: ItemGroup) {
  if (group.groupType !== 'webpage' || Number(group.id) < 0 || !window.confirm(`确定删除文件夹“${group.title}”吗？`))
    return
  try {
    const folderId = Number(group.id)
    const response = await deleteBookmarkFolder(folderId) as { code?: number, msg?: string }
    if (response.code !== 0)
      throw new Error(response.msg)
    ms.success('文件夹已删除')
    await getList()
  }
  catch { ms.error('文件夹删除失败') }
}

function openRename(group: ItemGroup) {
  renameGroup.value = group
  renameTitle.value = group.title ?? ''
  renameModalShow.value = true
}

async function saveRename() {
  const group = renameGroup.value
  const title = renameTitle.value.trim()
  if (!group || !title || renameSaving.value) {
    renameModalShow.value = false
    return
  }
  renameSaving.value = true
  try {
    const res = group.groupType === 'webpage' && Number(group.id) > 0
      ? await updateBookmarkFolder<Bookmark.Folder>(group.id as number, { name: title, description: group.description ?? '', sort: group.sort })
      : await editGroupApi<Panel.ItemIconGroup>({
          id: group.id,
          icon: group.icon ?? '',
          title,
          description: group.description ?? '',
          groupType: group.groupType ?? 'website',
          sort: group.sort,
        })
    if (res.code === 0) {
      ms.success(t('common.editSuccess'))
      getList()
    }
    else {
      ms.error(`${t('common.editFail')}:${res.msg}`)
    }
  }
  catch {
    ms.error(t('common.networkError'))
  }
  finally {
    renameSaving.value = false
    renameModalShow.value = false
  }
}

function handleSaveSort(group: ItemGroup) {
  if (!group.items)
    return
  if (group.groupType === 'webpage') {
    Promise.all(group.items.map((item, index) => item.bookmarkSource && item.bookmarkId != null
      ? updateBookmark(item.bookmarkId, { sort: index + 1, folderId: group.id })
      : Promise.resolve({ code: 0 })))
      .then(results => {
        if (results.every(result => result.code === 0)) {
          ms.success(t('common.saveSuccess'))
          group.sortStatus = false
        }
        else { ms.error(t('common.saveFail')) }
      })
    return
  }
  const saveItems: Common.SortItemRequest[] = []
  for (let i = 0; i < group.items.length; i++)
    saveItems.push({ id: group.items[i].id as number, sort: i + 1 })
  saveSort({ itemIconGroupId: group.id as number, sortItems: saveItems }).then(({ code, msg }) => {
    if (code === 0) {
      ms.success(t('common.saveSuccess'))
      group.sortStatus = false
    }
    else {
      ms.error(`${t('common.saveFail')}:${msg}`)
    }
  })
}

function toggleSortStatus(group: ItemGroup) {
  group.sortStatus = !group.sortStatus
  if (!group.sortStatus && group.id && group.groupType !== 'webpage')
    updateItemIconGroupByNet(group.id)
}

function scrollToGroup(group: ItemGroup) {
  const el = document.getElementById(`home-group-${group.id}`)
  el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function handleScroll() {
  const container = scrollContainerRef.value
  if (!container)
    return
  let current: number | null = null
  for (const group of filterGroups.value) {
    const el = document.getElementById(`home-group-${group.id}`)
    if (!el)
      continue
    if (el.getBoundingClientRect().top - container.getBoundingClientRect().top <= 80)
      current = group.id as number
  }
  activeGroupId.value = current
}

const themeOptions = computed(() => [
  { label: t('ange.theme.system'), key: 'auto', icon: () => h(LineIcon, { name: 'monitor', size: 15 }) },
  { label: t('ange.theme.light'), key: 'light', icon: () => h(LineIcon, { name: 'sun', size: 15 }) },
  { label: t('ange.theme.dark'), key: 'dark', icon: () => h(LineIcon, { name: 'moon', size: 15 }) },
])
const currentThemeIcon = computed(() => {
  if (appStore.theme === 'auto')
    return isDark.value ? 'moon' : 'monitor'
  return appStore.theme === 'dark' ? 'moon' : 'sun'
})

const languageOptions = computed(() => [
  { label: t('ange.language.zhCN'), key: 'zh-CN' },
  { label: t('ange.language.enUS'), key: 'en-US' },
])

const networkOptions = computed(() => [
  { label: panelState.panelConfig.networkLabelPrimary || t('ange.home.linkPrimary'), key: String(PanelStateNetworkModeEnum.wan) },
  { label: panelState.panelConfig.networkLabelSecondary || t('ange.home.linkSecondary'), key: String(PanelStateNetworkModeEnum.lan) },
])

function handleNetworkSelect(key: string | number) {
  const mode = Number(key) === PanelStateNetworkModeEnum.lan ? PanelStateNetworkModeEnum.lan : PanelStateNetworkModeEnum.wan
  panelState.setNetworkMode(mode)
  ms.success(mode === PanelStateNetworkModeEnum.lan ? t('panelHome.changeToLanModelSuccess') : t('panelHome.changeToWanModelSuccess'))
}

// Bing 壁纸轮换逻辑
let rotateTimer: any = null
const bingImages = ref<string[]>([])
const currentBingIndex = ref(0)

async function startBingRotation() {
  stopBingRotation()
  try {
    const res = await fetch('/api/openness/bingWallpaper?n=8')
    const data = await res.json()
    if (data.code === 0 && data.data?.urls && data.data.urls.length > 0) {
      bingImages.value = data.data.urls
      const currentUrl = panelState.panelConfig.backgroundImageSrc
      let startIndex = 0
      if (currentUrl) {
        const foundIndex = bingImages.value.indexOf(currentUrl)
        if (foundIndex !== -1)
          startIndex = (foundIndex + 1) % bingImages.value.length
      }
      currentBingIndex.value = startIndex
      if (bingImages.value[startIndex] !== currentUrl)
        panelState.panelConfig.backgroundImageSrc = bingImages.value[startIndex]
      const configuredInterval = Number(panelState.panelConfig.bingAutoRotateInterval)
      const interval = (Number.isFinite(configuredInterval) ? Math.max(1, Math.floor(configuredInterval)) : 60) * 60 * 1000
      rotateTimer = setInterval(() => {
        currentBingIndex.value = (currentBingIndex.value + 1) % bingImages.value.length
        panelState.panelConfig.backgroundImageSrc = bingImages.value[currentBingIndex.value]
      }, interval)
    }
  }
  catch (e) {
    console.error('Failed to fetch Bing wallpapers', e)
  }
}

function stopBingRotation() {
  if (rotateTimer) {
    clearInterval(rotateTimer)
    rotateTimer = null
  }
}

watch(() => panelState.panelConfig.bingAutoRotate, () => {
  if (panelState.panelConfig.bingAutoRotate)
    startBingRotation()
  else
    stopBingRotation()
}, { immediate: true })

watch(() => panelState.panelConfig.bingAutoRotateInterval, (newVal) => {
  if (panelState.panelConfig.bingAutoRotate)
    startBingRotation()
})

onMounted(() => {
  updateLocalUserInfo()
  loadCollapse()
  getList()
  panelState.updatePanelConfigByCloud()
  if (panelState.panelConfig.logoText)
    setTitle(panelState.panelConfig.logoText)
})

onUnmounted(() => {
  stopBingRotation()
})

onBeforeUnmount(() => {
  scrollContainerRef.value?.removeEventListener('scroll', handleScroll)
})

function handWindowIframeIdLoad() {
  windowIframeIsLoad.value = false
}
</script>

<template>
  <div class="home-shell" :class="{ 'is-clean': cleanCanvas }">
    <img
      v-if="!cleanCanvas"
      class="home-wallpaper"
      :src="panelState.panelConfig.backgroundImageSrc"
      alt=""
      draggable="false"
      :style="{ filter: `blur(${panelState.panelConfig.backgroundBlur || 0}px)` }"
    >
    <div class="home-mask" :style="{ background: cleanCanvas ? 'var(--sp-canvas)' : `rgba(0,0,0,${maskOpacity})` }" />

    <div ref="scrollContainerRef" class="home-scroll">
      <div
        class="home-content"
        :style="{
          marginTop: `${panelState.panelConfig.marginTop ?? 35}px`,
          marginBottom: `${panelState.panelConfig.marginBottom ?? 35}px`,
          maxWidth: `calc(${panelState.panelConfig.maxWidth ?? 1200}${panelState.panelConfig.maxWidthUnit || 'px'} + ${((panelState.panelConfig.marginX ?? 50)) * 2}px)`,
        }"
      >
        <!-- 顶栏 -->
        <header class="sp-topbar" :class="{ 'without-search': !panelState.panelConfig.searchBoxShow }">
          <div class="sp-mode-switcher sp-glass" role="tablist">
            <button
              type="button"
              class="sp-mode-btn"
              :class="{ active: viewMode === 'website' }"
              role="tab"
              :aria-selected="viewMode === 'website'"
              @click="viewMode = 'website'"
            >
              <LineIcon name="layout-grid" :size="14" />
              <span>{{ $t('ange.home.modeWebsite') }}</span>
              <span class="sp-mode-count">{{ modeWebsiteCount }}</span>
            </button>
            <button
              type="button"
              class="sp-mode-btn"
              :class="{ active: viewMode === 'webpage' }"
              role="tab"
              :aria-selected="viewMode === 'webpage'"
              @click="viewMode = 'webpage'"
            >
              <LineIcon name="bookmark" :size="14" />
              <span>{{ $t('ange.home.modeWebpage') }}</span>
              <span class="sp-mode-count">{{ modeWebpageCount }}</span>
            </button>
          </div>

          <div v-if="panelState.panelConfig.searchBoxShow" class="sp-search-wrap">
            <SearchBox @item-search="(v: string) => searchTerm = v" />
          </div>

          <div class="sp-tools sp-glass">
            <NDropdown v-if="panelState.panelConfig.netModeChangeButtonShow" trigger="click" placement="bottom-end" :options="networkOptions" @select="handleNetworkSelect">
              <button type="button" class="sp-tool-btn" :title="$t('ange.settings.networkLabels')" :aria-label="$t('ange.settings.networkLabels')">
                <LineIcon name="arrow-left-right" :size="15" />
              </button>
            </NDropdown>
            <NDropdown trigger="click" placement="bottom-end" :options="themeOptions" :value="appStore.theme" @select="(key: any) => appStore.setTheme(key)">
              <button type="button" class="sp-tool-btn" :title="$t('ange.theme.label')" :aria-label="$t('ange.theme.label')">
                <LineIcon :name="currentThemeIcon" :size="15" />
              </button>
            </NDropdown>
            <NDropdown trigger="click" placement="bottom-end" :options="languageOptions" :value="appStore.language" @select="(key: any) => appStore.setLanguage(key)">
              <button type="button" class="sp-tool-btn" :title="$t('ange.language.label')" :aria-label="$t('ange.language.label')">
                <LineIcon name="languages" :size="15" />
              </button>
            </NDropdown>
            <button
              v-if="filterGroups.length"
              type="button"
              class="sp-tool-btn"
              :title="allCollapsed ? $t('ange.home.expandAll') : $t('ange.home.collapseAll')"
              :aria-label="allCollapsed ? $t('ange.home.expandAll') : $t('ange.home.collapseAll')"
              @click="toggleAllCollapse"
            >
              <LineIcon :name="allCollapsed ? 'maximize-2' : 'minimize-2'" :size="15" />
            </button>
            <button v-if="isLoggedIn" type="button" class="sp-tool-btn" :title="$t('appLauncher.title')" :aria-label="$t('appLauncher.title')" @click="settingModalShow = true">
              <LineIcon name="settings" :size="15" />
            </button>
            <button v-else type="button" class="sp-tool-btn" :title="$t('panelHome.goToLogin')" :aria-label="$t('panelHome.goToLogin')" @click="router.push('/login')">
              <LineIcon name="log-in" :size="15" />
            </button>
          </div>
        </header>

        <div v-if="viewMode === 'webpage'" class="sp-bookmark-tools sp-glass">
          <label class="sp-bookmark-folder-select">
            <span>文件夹</span>
            <select v-model="selectedBookmarkFolder">
              <option value="">全部</option>
              <option v-for="folder in webpageGroups" :key="folder.id" :value="String(folder.id)">{{ folder.title }}</option>
            </select>
          </label>
          <label class="sp-bookmark-folder-select">
            <span>排序</span>
            <select v-model="bookmarkSort">
              <option value="default">默认</option>
              <option value="newest">最新</option>
              <option value="oldest">最早</option>
              <option value="title">标题</option>
            </select>
          </label>
          <button type="button" class="sp-bookmark-action" :class="{ active: bookmarkFavoriteOnly }" @click="bookmarkFavoriteOnly = !bookmarkFavoriteOnly">
            仅收藏
          </button>
          <span class="sp-bookmark-current-tag">当前标签：{{ selectedBookmarkTag || '全部' }}</span>
          <button v-for="tag in bookmarkTags" :key="tag" type="button" class="sp-bookmark-tag" :class="{ active: selectedBookmarkTag === tag }" @click="selectedBookmarkTag = selectedBookmarkTag === tag ? '' : tag">
            {{ tag }}
          </button>
          <button v-if="isLoggedIn" type="button" class="sp-bookmark-action" @click="createBookmarkFolderFromToolbar">新建文件夹</button>
          <button type="button" class="sp-bookmark-action" :disabled="bookmarkImporting" @click="openBookmarkImport">导入</button>
          <label class="sp-bookmark-folder-select">
            <span>重复项</span>
            <select v-model="bookmarkImportConflict">
              <option value="skip">跳过</option>
              <option value="update">更新</option>
              <option value="duplicate">保留重复</option>
            </select>
          </label>
          <button type="button" class="sp-bookmark-action" @click="handleBookmarkExport('json')">导出 JSON</button>
          <button type="button" class="sp-bookmark-action" @click="handleBookmarkExport('html')">导出 HTML</button>
          <button type="button" class="sp-bookmark-action" @click="handleBookmarkExport('csv')">导出 CSV</button>
          <input ref="bookmarkImportInput" type="file" accept="application/json,.json,text/html,.html,.htm,text/csv,.csv" hidden @change="handleBookmarkImport">
        </div>

        <!-- 主视觉 -->
        <section v-if="panelState.panelConfig.brandShow" class="sp-hero">
          <div class="sp-hero-brand">
            <img v-if="panelState.panelConfig.logoImageSrc" class="sp-hero-logo" :src="panelState.panelConfig.logoImageSrc" alt="">
            <span class="sp-hero-title">{{ panelState.panelConfig.logoText }}</span>
          </div>
          <Clock :hide-second="!panelState.panelConfig.clockShowSecond" :date-show="panelState.panelConfig.dateShow ?? true" />
        </section>

        <!-- 系统监控状态 -->
        <div
          v-if="panelState.panelConfig.systemMonitorShow
            && ((panelState.panelConfig.systemMonitorPublicVisitModeShow && authStore.visitMode === VisitMode.VISIT_MODE_PUBLIC)
              || isLoggedIn)"
          class="home-monitor"
        >
          <SystemMonitor
            :allow-edit="isLoggedIn"
            :show-title="panelState.panelConfig.systemMonitorShowTitle"
          />
        </div>

        <!-- 分组列表 -->
        <div class="home-groups">
          <section
            v-for="group in filterGroups"
            :id="`home-group-${group.id}`"
            :key="group.id"
            class="sp-group-section"
          >
            <div class="sp-group-head">
              <button type="button" class="sp-group-toggle" :aria-expanded="!isCollapsed(group)" @click="toggleCollapse(group)">
                <LineIcon name="chevron-down" :size="14" class="sp-group-chevron" :class="{ collapsed: isCollapsed(group) }" />
                <span class="sp-group-title">{{ group.title }}</span>
                <span class="sp-group-count">{{ group.items?.length ?? 0 }}</span>
              </button>

              <div v-if="isLoggedIn" class="sp-group-actions">
                <button v-if="!isCollapsed(group)" type="button" class="sp-group-action" :title="group.sortStatus ? $t('common.reset') : $t('common.sort')" @click="toggleSortStatus(group)">
                  <LineIcon :name="group.sortStatus ? 'rotate-ccw' : 'grip-vertical'" :size="14" />
                </button>
                <button type="button" class="sp-group-action" :title="$t('common.add')" @click="handleAddItem(group.id)">
                  <LineIcon name="plus" :size="15" />
                </button>
                <button type="button" class="sp-group-action" :title="$t('common.edit')" @click="openRename(group)">
                  <LineIcon name="square-pen" :size="14" />
                </button>
                <button v-if="viewMode === 'webpage' && Number(group.id) >= 0" type="button" class="sp-group-action is-danger" title="删除文件夹" @click="removeBookmarkFolder(group)">
                  <LineIcon name="trash-2" :size="14" />
                </button>
                <button v-if="group.sortStatus" type="button" class="sp-group-action is-accent" :title="$t('common.saveSort')" @click="handleSaveSort(group)">
                  <LineIcon name="save" :size="14" />
                </button>
              </div>
            </div>

            <div v-show="!isCollapsed(group)" class="sp-group-body">
              <div v-if="!group.items" class="sp-group-skeleton">
                <NSkeleton height="84px" width="84px" :sharp="false" class="sp-skel" />
                <NSkeleton height="84px" width="84px" :sharp="false" class="sp-skel" />
                <NSkeleton height="84px" width="84px" :sharp="false" class="sp-skel" />
                <NSkeleton height="84px" width="84px" :sharp="false" class="sp-skel" />
              </div>

              <template v-else>
                <!-- 网站宫格 -->
                <template v-if="viewMode === 'website'">
                  <VueDraggable
                    v-model="group.items"
                    item-key="sort"
                    :animation="300"
                    :disabled="!group.sortStatus"
                    :class="panelState.panelConfig.iconStyle === PanelPanelConfigStyleEnum.info ? 'grid-detail' : 'grid-compact'"
                  >
                    <div
                      v-for="item in group.items"
                      :key="item.id"
                      :class="group.sortStatus ? 'cursor-move' : 'cursor-pointer'"
                      :title="item.description"
                      @click="group.sortStatus ? handleEditItem({ ...item }) : handleItemClick(item, $event)"
                      @contextmenu="handleContextMenu($event, item)"
                    >
                      <AppIcon
                        :item-info="item"
                        :icon-text-color="panelState.panelConfig.iconTextColor"
                        :icon-text-info-hide-description="panelState.panelConfig.iconTextInfoHideDescription || false"
                        :icon-text-icon-hide-title="panelState.panelConfig.iconTextIconHideTitle || false"
                        :icon-style="panelState.panelConfig.iconStyle ?? PanelPanelConfigStyleEnum.icon"
                      />
                    </div>

                    <div v-if="group.items.length === 0 && isLoggedIn" class="sp-empty-tile" @click="handleAddItem(group.id)">
                      <div class="sp-empty-tile-surface">
                        <LineIcon name="plus" :size="22" />
                      </div>
                      <span class="sp-empty-tile-label">{{ $t('iconItem.add') }}</span>
                    </div>
                    <div v-if="group.items.length === 0 && !isLoggedIn" class="sp-empty-text">
                      {{ $t('ange.common.empty') }}
                    </div>
                  </VueDraggable>
                </template>

                <!-- 网页收藏行 -->
                <template v-else>
                  <div v-if="group.items.length === 0 && !isLoggedIn" class="sp-empty-text">
                    {{ $t('ange.common.empty') }}
                  </div>
                  <div v-else class="bookmark-list">
                    <div v-if="group.items.length === 0 && isLoggedIn" class="sp-empty-row" @click="handleAddItem(group.id)">
                      <LineIcon name="plus" :size="15" />
                      <span>{{ $t('iconItem.add') }}</span>
                    </div>
                    <template v-for="item in group.items" :key="item.id">
                      <BookmarkRow
                        :item="item"
                        :allow-edit="isLoggedIn"
                        @open="(i, e) => group.sortStatus ? handleEditItem({ ...i }) : handleItemClick(i, e)"
                        @edit="handleEditItem"
                        @delete="(i) => { currentRightSelectItem = i; handleRightMenuSelect('delete') }"
                        @pin="togglePin"
                        @contextmenu="handleContextMenu"
                      />
                    </template>
                  </div>
                </template>
              </template>
            </div>
          </section>

          <div v-if="filterGroups.length === 0" class="sp-all-empty">
            <LineIcon name="sparkles" :size="26" />
            <p>{{ searchTerm ? $t('ange.home.noSearchResult') : $t('ange.home.noGroups') }}</p>
          </div>
        </div>

        <div class="home-footer" v-html="panelState.panelConfig.footerHtml" />
      </div>
    </div>

    <!-- 左侧目录导航 -->
    <nav v-if="filterGroups.length > 1" class="sp-rail" :aria-label="$t('ange.home.railLabel')">
      <button
        v-for="group in filterGroups"
        :key="group.id"
        type="button"
        class="sp-rail-dot"
        :class="{ active: activeGroupId === group.id }"
        :title="group.title"
        :aria-label="group.title"
        @click="scrollToGroup(group)"
      />
    </nav>

    <!-- 右键菜单 -->
    <NDropdown
      placement="bottom-start"
      trigger="manual"
      :x="dropdownMenuX"
      :y="dropdownMenuY"
      :options="buildContextOptions()"
      :show="dropdownShow"
      :on-clickoutside="onClickoutside"
      @select="handleRightMenuSelect"
    />

    <!-- 悬浮：编辑器 / 设置 -->
    <AppStarter v-model:visible="settingModalShow" />
    <EditItem v-model:visible="editItemInfoShow" :item-info="editItemInfoData" :item-group-id="currentAddItenIconGroupId" :mode="viewMode" @done="handleEditSuccess" />

    <!-- 分组重命名 -->
    <NModal
      v-model:show="renameModalShow"
      preset="card"
      style="max-width: 360px; border-radius: var(--sp-ui-radius-lg);"
      :title="$t('ange.home.renameGroup')"
      :bordered="false"
      role="dialog"
      aria-modal="true"
    >
      <NInput v-model:value="renameTitle" maxlength="50" :placeholder="$t('apps.itemGroupManage.groupName')" @keydown.enter="saveRename" />
      <template #action>
        <div class="sp-modal-actions">
          <NButton quaternary @click="renameModalShow = false">
            {{ $t('common.cancel') }}
          </NButton>
          <NButton type="primary" :loading="renameSaving" @click="saveRename">
            {{ $t('common.save') }}
          </NButton>
        </div>
      </template>
    </NModal>

    <NBackTop :listen-to="() => scrollContainerRef" :right="14" :bottom="14">
      <div class="sp-backtop sp-glass" :title="$t('ange.home.backTop')">
        <LineIcon name="arrow-up" :size="15" />
      </div>
    </NBackTop>

    <!-- iframe 弹窗 -->
    <NModal
      v-model:show="windowShow"
      :mask-closable="false"
      preset="card"
      style="max-width: 1000px; height: 600px; border-radius: var(--sp-ui-radius-lg);"
      :bordered="true"
      size="small"
      role="dialog"
      aria-modal="true"
    >
      <template #header>
        <div class="sp-iframe-header">
          <span class="sp-iframe-title">{{ windowTitle }}</span>
          <NSpin v-if="windowIframeIsLoad" size="small" />
        </div>
      </template>
      <div class="sp-iframe-body">
        <NSpin v-if="windowIframeIsLoad" style="height: 100%;" content-style="height:100%; display:flex; align-items:center; justify-content:center;" />
        <iframe
          v-show="!windowIframeIsLoad"
          class="sp-iframe"
          :src="windowSrc"
          frameborder="0"
          @load="handWindowIframeIdLoad"
        />
      </div>
    </NModal>
  </div>
</template>

<style>
body,
html {
  overflow: hidden;
  background-color: var(--sp-canvas);
}
</style>

<style scoped>
.home-shell {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  user-select: none;
}

.home-wallpaper {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  transform: none;
  transition: filter .4s var(--sp-ease);
}

.home-mask {
  position: absolute;
  inset: 0;
  transition: background .3s var(--sp-ease);
}

.home-scroll {
  position: absolute;
  inset: 0;
  overflow: auto;
  scrollbar-width: thin;
}

.home-content {
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  margin: 0 auto;
  padding: 0 max(20px, calc((100% - var(--sp-content-max, 1300px)) / 2 + var(--sp-content-pad, 50px)));
  padding-left: var(--sp-content-pad, 50px);
  padding-right: var(--sp-content-pad, 50px);
}

/* topbar */
.sp-topbar {
  order: 2;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-height: 42px;
}

.sp-topbar.without-search {
  grid-template-columns: auto auto;
}

.sp-topbar.without-search .sp-tools {
  justify-self: end;
}

.sp-bookmark-tools {
  order: 3;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-height: 32px;
  padding: 4px 8px;
  border-radius: var(--sp-ui-radius-sm);
}

.sp-bookmark-folder-select {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--sp-bg-text-muted);
  font-size: 11px;
  white-space: nowrap;
}

.sp-bookmark-folder-select select {
  max-width: 150px;
  border: 1px solid var(--sp-bg-border);
  border-radius: var(--sp-ui-radius-pill);
  padding: 3px 8px;
  color: var(--sp-bg-text);
  background: var(--sp-control-bg);
  font: inherit;
}

.sp-bookmark-current-tag {
  color: var(--sp-bg-text-muted);
  font-size: 11px;
  white-space: nowrap;
}

.sp-bookmark-tag,
.sp-bookmark-action {
  border: 1px solid var(--sp-bg-border);
  border-radius: var(--sp-ui-radius-pill);
  padding: 3px 9px;
  background: transparent;
  color: var(--sp-bg-text-muted);
  font-size: 11px;
  cursor: pointer;
}

.sp-bookmark-tag.active,
.sp-bookmark-tag:hover,
.sp-bookmark-action:hover {
  border-color: var(--sp-accent);
  background: var(--sp-accent-tint);
  color: var(--sp-bg-text);
}

.sp-bookmark-action:disabled {
  cursor: wait;
  opacity: .55;
}

.sp-glass {
  border-radius: var(--sp-ui-radius);
  background: var(--sp-control-bg);
  -webkit-backdrop-filter: var(--sp-control-blur);
  backdrop-filter: var(--sp-control-blur);
  border: 1px solid var(--sp-bg-border);
  box-shadow: var(--sp-shadow-sm);
}

.sp-mode-switcher {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
}

.sp-mode-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 10px;
  border: 0;
  border-radius: 11px;
  background: transparent;
  color: var(--sp-bg-text-muted);
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 550;
  cursor: pointer;
  transition: background-color var(--sp-dur-fast) var(--sp-ease), color var(--sp-dur-fast) var(--sp-ease), box-shadow var(--sp-dur-fast) var(--sp-ease);
}

.sp-mode-btn:hover {
  color: var(--sp-bg-text);
  background: var(--sp-control-bg-hover);
}

.sp-mode-btn.active {
  color: var(--sp-bg-text);
  background: var(--sp-tabs-active-bg);
  box-shadow: var(--sp-shadow-sm);
}

.sp-mode-count {
  min-width: 18px;
  height: 16px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0 5px;
  border-radius: var(--sp-ui-radius-pill);
  background: var(--sp-accent-tint);
  color: inherit;
  font-family: var(--sp-font-mono);
  font-size: 10px;
  font-weight: 650;
}

.sp-search-wrap {
  width: 100%;
  max-width: none;
  justify-self: center;
}

.sp-tools {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
}

.sp-starter-user {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 130px;
  height: 30px;
  padding: 0 9px;
  border: 0;
  border-radius: 11px;
  background: transparent;
  color: var(--sp-bg-text-muted);
  cursor: pointer;
  font: inherit;
  font-size: 11px;
}

.sp-starter-user span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sp-starter-user:hover {
  color: var(--sp-bg-text);
  background: var(--sp-control-bg-hover);
}

.sp-tool-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border: 0;
  border-radius: 11px;
  background: transparent;
  color: var(--sp-bg-text-muted);
  cursor: pointer;
  transition: background-color var(--sp-dur-fast) var(--sp-ease), color var(--sp-dur-fast) var(--sp-ease), box-shadow var(--sp-dur-fast) var(--sp-ease);
}

.sp-tool-btn:hover {
  color: var(--sp-bg-text);
  background: var(--sp-control-bg-hover);
  box-shadow: var(--sp-control-hover-glow);
}

/* hero */
.sp-hero {
  order: 1;
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  gap: 18px;
  margin: 12px 0 24px;
  text-align: center;
}

.sp-hero-brand {
  display: flex;
  align-items: center;
  gap: 12px;
  flex: 0 0 auto;
}

.sp-hero-logo {
  width: 40px;
  height: 40px;
  border-radius: 13px;
  object-fit: cover;
  box-shadow: var(--sp-shadow-md);
}

.sp-hero :deep(.clock) {
  display: flex;
  align-items: baseline;
  gap: 10px;
  width: auto;
  flex: 0 0 auto;
}

.sp-hero :deep(.clock-date-line) {
  margin-top: 0;
  white-space: nowrap;
}

.sp-hero-title {
  color: var(--sp-bg-text);
  font-size: 28px;
  font-weight: 650;
  letter-spacing: -.035em;
  line-height: 1.2;
  text-shadow: 0 2px 18px rgba(0, 0, 0, .45);
}

/* monitor */
.home-monitor {
  order: 4;
  margin-bottom: 28px;
}

/* groups */
.home-groups {
  order: 5;
  display: flex;
  flex-direction: column;
  gap: 28px;
}

.sp-group-section {
  scroll-margin-top: 80px;
}

.sp-group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 14px;
  min-height: 30px;
}

.sp-group-toggle {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  border: 0;
  padding: 0;
  background: transparent;
  cursor: pointer;
}

.sp-group-chevron {
  color: var(--sp-bg-text-muted);
  transition: transform var(--sp-dur-fast) var(--sp-ease);
}

.sp-group-chevron.collapsed {
  transform: rotate(-90deg);
}

.sp-group-title {
  color: var(--sp-bg-text);
  font-size: 16px;
  font-weight: 600;
  letter-spacing: -.02em;
  text-shadow: 0 1px 10px rgba(0, 0, 0, .4);
}

.sp-group-count {
  display: inline-flex;
  align-items: center;
  min-width: 20px;
  height: 18px;
  padding: 0 6px;
  border-radius: var(--sp-ui-radius-pill);
  background: var(--sp-control-bg);
  color: var(--sp-bg-text-muted);
  font-family: var(--sp-font-mono);
  font-size: 10.5px;
  font-weight: 650;
  -webkit-backdrop-filter: var(--sp-control-blur);
  backdrop-filter: var(--sp-control-blur);
}

.sp-group-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  opacity: 0;
  transition: opacity var(--sp-dur-fast) var(--sp-ease);
}

.sp-group-section:hover .sp-group-actions {
  opacity: 1;
}

.sp-group-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--sp-bg-text-muted);
  cursor: pointer;
  transition: background-color var(--sp-dur-fast) var(--sp-ease), color var(--sp-dur-fast) var(--sp-ease);
}

.sp-group-action:hover {
  background: var(--sp-control-bg-hover);
  color: var(--sp-bg-text);
}

.sp-group-action.is-accent {
  color: var(--sp-bg-text);
  background: var(--sp-accent-tint);
}

.sp-group-skeleton {
  display: flex;
  gap: 18px;
}

.sp-skel {
  border-radius: var(--sp-ui-radius) !important;
  background: var(--sp-icon-skeleton-bg) !important;
}

/* grids */
.grid-compact {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(60px, 1fr));
  gap: 18px;
  justify-items: start;
}

.grid-detail {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 16px;
}

@media (max-width: 520px) {
  .grid-compact {
    grid-template-columns: repeat(4, 1fr);
  }

  .grid-detail {
    grid-template-columns: 1fr;
  }
}

.bookmark-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

/* empty states */
.sp-empty-tile {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  cursor: pointer;
}

.sp-empty-tile-surface {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 60px;
  height: 60px;
  border-radius: var(--sp-ui-radius);
  border: 1px dashed var(--sp-bg-border);
  background: var(--sp-control-bg);
  color: var(--sp-bg-text-muted);
  -webkit-backdrop-filter: var(--sp-control-blur);
  backdrop-filter: var(--sp-control-blur);
  transition: border-color var(--sp-dur-fast) var(--sp-ease), color var(--sp-dur-fast) var(--sp-ease), box-shadow var(--sp-dur-fast) var(--sp-ease);
}

.sp-empty-tile:hover .sp-empty-tile-surface {
  border-color: var(--sp-hover-border);
  color: var(--sp-bg-text);
  box-shadow: var(--sp-control-hover-glow);
}

.sp-empty-tile-label {
  color: var(--sp-bg-text-muted);
  font-size: 12px;
}

.sp-empty-row {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  height: 44px;
  border: 1px dashed var(--sp-bg-border);
  border-radius: var(--sp-ui-radius-sm);
  color: var(--sp-bg-text-muted);
  cursor: pointer;
  transition: border-color var(--sp-dur-fast) var(--sp-ease), color var(--sp-dur-fast) var(--sp-ease);
}

.sp-empty-row:hover {
  border-color: var(--sp-hover-border);
  color: var(--sp-bg-text);
}

.sp-empty-text {
  padding: 20px 4px;
  color: var(--sp-bg-text-muted);
  font-size: 12.5px;
}

.sp-all-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 70px 0;
  color: var(--sp-bg-text-muted);
}

.sp-all-empty p {
  margin: 0;
  font-size: 13px;
}

/* rail */
.sp-rail {
  position: fixed;
  left: 14px;
  top: 50%;
  transform: translateY(-50%);
  display: flex;
  flex-direction: column;
  gap: 8px;
  z-index: 20;
}

.sp-rail-dot {
  width: 8px;
  height: 8px;
  padding: 0;
  border: 0;
  border-radius: var(--sp-ui-radius-pill);
  background: var(--sp-control-bg);
  box-shadow: 0 0 0 1px var(--sp-bg-border);
  cursor: pointer;
  transition: background-color var(--sp-dur-fast) var(--sp-ease), transform var(--sp-dur-fast) var(--sp-ease);
}

.sp-rail-dot:hover {
  transform: scale(1.3);
}

.sp-rail-dot.active {
  background: var(--sp-accent);
  transform: scale(1.3);
}

/* backtop */
.sp-backtop {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  color: var(--sp-bg-text-muted);
  cursor: pointer;
}

.sp-backtop:hover {
  color: var(--sp-bg-text);
}

/* footer */
.home-footer {
  order: 6;
  margin-top: 46px;
  color: var(--sp-bg-text-muted);
  font-size: 12px;
}

.home-footer :deep(a) {
  color: inherit;
}

/* modal actions */
.sp-modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

/* iframe modal */
.sp-iframe-header {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.sp-iframe-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 14px;
}

.sp-iframe-body {
  height: 100%;
  border-radius: 13px;
  overflow: hidden;
  border: 1px solid var(--sp-border);
}

.sp-iframe {
  width: 100%;
  height: 100%;
  border: 0;
}

/* mobile */
@media (max-width: 760px) {
  .home-content {
    padding-left: 16px;
    padding-right: 16px;
  }

  /* Stack controls instead of letting the mode switcher and tool bar
     compete for a narrow first row. The tool bar can also wrap when
     optional controls (network, account, settings) are enabled. */
  .sp-topbar,
  .sp-topbar.without-search {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas:
      'switcher'
      'tools'
      'search';
    row-gap: 8px;
  }

  .sp-mode-switcher {
    grid-area: switcher;
    width: 100%;
  }

  .sp-mode-btn {
    min-width: 0;
    flex: 1 1 0;
    justify-content: center;
    padding-left: 6px;
    padding-right: 6px;
  }

  .sp-tools {
    grid-area: tools;
    justify-self: stretch;
    max-width: 100%;
    flex-wrap: wrap;
    justify-content: flex-end;
  }

  .sp-search-wrap {
    grid-area: search;
    max-width: none;
  }

  .sp-hero {
    flex-wrap: wrap;
    margin: 28px 0 24px;
  }

  .sp-hero-brand {
    min-width: 0;
    max-width: 100%;
  }

  .sp-hero-title {
    max-width: 100%;
    overflow: hidden;
    font-size: 22px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .sp-hero :deep(.clock) {
    max-width: 100%;
    flex-wrap: wrap;
    justify-content: center;
  }

  .sp-group-toggle {
    min-width: 0;
    flex: 1 1 auto;
  }

  .sp-group-title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .sp-group-actions {
    flex-shrink: 0;
    opacity: 1;
  }

  .sp-rail {
    display: none;
  }
}

@media (max-width: 420px) {
  .sp-tools {
    gap: 0;
  }

  .sp-starter-user {
    width: 30px;
    padding: 0;
  }

  .sp-starter-user span {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .home-wallpaper,
  .sp-mode-btn,
  .sp-tool-btn,
  .tile-compact-surface,
  .bookmark-row,
  .sp-group-chevron {
    transition: none !important;
  }
}
</style>
