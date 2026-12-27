const MENU_ID = 'sun-panel-save-page'
const DEFAULT_BASE = 'https://home.sundays.ink'

async function syncBookmarks() {
  const settings = await chrome.storage.local.get({ base: DEFAULT_BASE, token: '', deviceId: '' })
  if (!settings.token)
    throw new Error('missing token')
  const deviceId = settings.deviceId || `chrome-${crypto.randomUUID()}`
  if (!settings.deviceId)
    await chrome.storage.local.set({ deviceId })
  const tree = await chrome.bookmarks.getTree()
  const state = await chrome.storage.local.get({ syncRevision: 0 })
  const payload = { deviceId, clientRevision: Number(state.syncRevision || 0), tree: tree[0] || { id: '0', type: 'folder', title: '', children: [] } }
  const response = await fetch(`${settings.base.replace(/\/$/, '')}/api/bookmarks/tree`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${settings.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok || (result.code !== undefined && result.code !== 0))
    throw new Error(result.msg || `HTTP ${response.status}`)
  const data = result.data || result
  if (Number.isFinite(Number(data.revision)))
    await chrome.storage.local.set({ syncRevision: Number(data.revision) })
  return data
}

function isFolder(node) {
  return node?.type === 'folder' || Array.isArray(node?.children)
}

function nodeKey(node) {
  return `${isFolder(node) ? 'folder' : 'bookmark'}\u0000${node?.title || ''}\u0000${node?.url || ''}`
}

async function restoreBookmarks() {
  const settings = await chrome.storage.local.get({ base: DEFAULT_BASE, token: '', deviceId: '' })
  if (!settings.token)
    throw new Error('missing token')
  const deviceId = settings.deviceId || 'default'
  const response = await fetch(`${settings.base.replace(/\/$/, '')}/api/bookmarks/tree?deviceId=${encodeURIComponent(deviceId)}`, {
    headers: { Authorization: `Bearer ${settings.token}` },
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok || (result.code !== undefined && result.code !== 0))
    throw new Error(result.msg || `HTTP ${response.status}`)
  const serverTree = result.data?.tree || result.tree
  if (!serverTree)
    throw new Error('Sun-Panel 中没有可恢复的书签树')

  const chromeRoots = await chrome.bookmarks.getTree()
  const chromeRoot = chromeRoots[0]
  const roots = Array.isArray(serverTree) ? serverTree : [serverTree]
  const managedRoots = roots.flatMap(root => root.children || [])
  const summary = { created: 0, updated: 0, removed: 0 }

  async function reconcileChildren(serverChildren, parentId) {
    const current = await chrome.bookmarks.getChildren(parentId)
    const byId = new Map(current.map(node => [String(node.id), node]))
    const byKey = new Map()
    for (const node of current)
      byKey.set(nodeKey(node), node)
    const used = new Set()

    for (let index = 0; index < (serverChildren || []).length; index++) {
      const serverNode = serverChildren[index]
      const wantedFolder = isFolder(serverNode)
      let target = byId.get(String(serverNode.id))
      if (!target || (isFolder(target) !== wantedFolder))
        target = byKey.get(nodeKey(serverNode))

      if (target && used.has(String(target.id)))
        target = undefined
      if (!target) {
        const details = { parentId, title: serverNode.title || '' }
        if (!wantedFolder)
          details.url = serverNode.url || ''
        target = await chrome.bookmarks.create(details)
        summary.created++
      }

      used.add(String(target.id))
      const patch = {}
      if ((target.title || '') !== (serverNode.title || ''))
        patch.title = serverNode.title || ''
      if (!wantedFolder && target.url !== serverNode.url)
        patch.url = serverNode.url || ''
      if (Object.keys(patch).length)
        await chrome.bookmarks.update(target.id, patch), summary.updated++

      const desiredIndex = Math.min(index, Math.max(0, current.length - 1))
      if (target.index !== desiredIndex || String(target.parentId) !== String(parentId)) {
        await chrome.bookmarks.move(target.id, { parentId, index })
        summary.updated++
      }
      if (wantedFolder)
        await reconcileChildren(serverNode.children || [], target.id)
    }

    for (const node of current) {
      if (!used.has(String(node.id))) {
        await chrome.bookmarks.removeTree(node.id)
        summary.removed++
      }
    }
  }

  // Chrome's system roots cannot be removed. Match each server root child to
  // the corresponding Chrome system root, then reconcile only its contents.
  const chromeSystemRoots = chromeRoot.children || []
  for (const serverRoot of roots) {
    for (const serverRootChild of serverRoot.children || []) {
      const targetRoot = chromeSystemRoots.find(node => String(node.id) === String(serverRootChild.id))
        || chromeSystemRoots.find(node => node.title === serverRootChild.title)
      if (targetRoot)
        await reconcileChildren(serverRootChild.children || [], targetRoot.id)
    }
  }

  // Refresh the server snapshot so newly-created Chrome IDs become canonical.
  const refreshed = await chrome.bookmarks.getTree()
  const upload = await fetch(`${settings.base.replace(/\/$/, '')}/api/bookmarks/tree`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${settings.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceId, tree: refreshed[0], clientRevision: Number(result.data?.revision || 0) }),
  })
  const uploadResult = await upload.json().catch(() => ({}))
  if (!upload.ok || (uploadResult.code !== undefined && uploadResult.code !== 0))
    throw new Error(uploadResult.msg || `HTTP ${upload.status}`)
  return { ...summary, revision: uploadResult.data?.revision || 0, managedRoots: managedRoots.length }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== 'sync-bookmarks')
    if (message?.type !== 'restore-bookmarks')
      return false
  const task = message.type === 'restore-bookmarks' ? restoreBookmarks : syncBookmarks
  task()
    .then(data => sendResponse({ ok: true, data }))
    .catch(error => sendResponse({ ok: false, error: error.message }))
  return true
})

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: MENU_ID,
    title: '保存到 Sun-Panel',
    contexts: ['page', 'link'],
  })
})

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== MENU_ID)
    return
  const settings = await chrome.storage.local.get({ base: DEFAULT_BASE, token: '' })
  if (!settings.token)
    return
  const url = info.linkUrl || tab?.url
  if (!url || !/^https?:/i.test(url))
    return
  try {
    const response = await fetch(`${settings.base.replace(/\/$/, '')}/api/bookmarks`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${settings.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: tab?.title || url, url, isFavorite: true }),
    })
    if (!response.ok)
      throw new Error(`HTTP ${response.status}`)
    chrome.notifications.create({ type: 'basic', iconUrl: 'icon.svg', title: 'Sun-Panel', message: '网页已保存到公开书签' })
  }
  catch {
    chrome.notifications.create({ type: 'basic', iconUrl: 'icon.svg', title: 'Sun-Panel 保存失败', message: '请检查 Token 或打开插件重试' })
  }
})
