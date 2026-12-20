const MENU_ID = 'sun-panel-save-page'
const DEFAULT_BASE = 'https://home.sundays.ink'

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
    const response = await fetch(`${settings.base.replace(/\\/$/, '')}/api/bookmarks`, {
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
