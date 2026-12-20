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
    await fetch(`${settings.base.replace(/\\/$/, '')}/api/bookmarks`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${settings.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: tab?.title || url, url, isFavorite: true }),
    })
  }
  catch { /* Popup remains available for retry and folder/tag editing. */ }
})
