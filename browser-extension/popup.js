const DEFAULT_BASE = 'https://home.sundays.ink'
const $ = (id) => document.getElementById(id)

function setStatus(message, error = false) {
  const node = $('status')
  node.textContent = message
  node.classList.toggle('error', error)
}

async function activePage() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  $('title').value = tab?.title || ''
  $('url').value = tab?.url || ''
}

async function loadSettings() {
  const settings = await chrome.storage.local.get({ base: DEFAULT_BASE, token: '' })
  $('base').value = settings.base
  $('token').value = settings.token
  if (!settings.token)
    setStatus('请先在“连接设置”中填写 API Token。', true)
  try {
    const response = await fetch(`${settings.base.replace(/\/$/, '')}/api/bookmark-folders`, {
      headers: { Authorization: `Bearer ${settings.token}` },
    })
    if (!response.ok)
      return
    const payload = await response.json()
    for (const folder of payload.data?.list || payload.list || []) {
      const option = document.createElement('option')
      option.value = folder.id
      option.textContent = folder.name
      $('folder').append(option)
    }
  }
  catch { /* Folder loading is optional; saving reports the actionable error. */ }
}

$('clear-token').addEventListener('click', async () => {
  await chrome.storage.local.remove('token')
  $('token').value = ''
  setStatus('已清除 Token，请重新填写。', true)
})

$('save').addEventListener('click', async () => {
  const base = $('base').value.trim().replace(/\/$/, '')
  const token = $('token').value.trim()
  const url = $('url').value.trim()
  if (!base || !token || !url) {
    setStatus('请填写地址、Token，并确认当前页面网址。', true)
    return
  }
  await chrome.storage.local.set({ base, token })
  $('save').disabled = true
  setStatus('正在保存…')
  try {
    const response = await fetch(`${base}/api/bookmarks`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: $('title').value.trim() || url,
        url,
        description: $('note').value.trim(),
        note: $('note').value.trim(),
        folderId: $('folder').value || null,
        tags: $('tags').value.split(',').map(tag => tag.trim()).filter(Boolean),
        isFavorite: true,
      }),
    })
    const payload = await response.json().catch(() => ({}))
    if (!response.ok || payload.code !== 0)
      throw new Error(payload.msg || `HTTP ${response.status}`)
    setStatus('已保存到 Sun-Panel。')
  }
  catch (error) {
    setStatus(`保存失败：${error.message}`, true)
  }
  finally {
    $('save').disabled = false
  }
})

$('sync').addEventListener('click', async () => {
  const base = $('base').value.trim().replace(/\/$/, '')
  const token = $('token').value.trim()
  if (!base || !token) {
    setStatus('请填写地址和 API Token。', true)
    return
  }
  await chrome.storage.local.set({ base, token })
  $('sync').disabled = true
  setStatus('正在同步浏览器书签…')
  try {
    const result = await chrome.runtime.sendMessage({ type: 'sync-bookmarks' })
    if (!result?.ok)
      throw new Error(result?.error || '同步失败')
    const summary = result.data || {}
    const nodeCount = Array.isArray(summary.nodes) ? summary.nodes.length : 0
    setStatus(`同步完成：${nodeCount} 个书签节点，版本 ${summary.revision || 0}。`)
  }
  catch (error) {
    setStatus(`同步失败：${error.message}`, true)
  }
  finally {
    $('sync').disabled = false
  }
})

$('restore').addEventListener('click', async () => {
  const base = $('base').value.trim().replace(/\/$/, '')
  const token = $('token').value.trim()
  if (!base || !token) {
    setStatus('请填写地址和 API Token。', true)
    return
  }
  if (!confirm('这会让 Chrome 书签内容以 Sun-Panel 为准，并删除目标目录中未包含的书签。确定继续吗？'))
    return
  await chrome.storage.local.set({ base, token })
  $('restore').disabled = true
  setStatus('正在从 Sun-Panel 恢复书签…')
  try {
    const result = await chrome.runtime.sendMessage({ type: 'restore-bookmarks' })
    if (!result?.ok)
      throw new Error(result?.error || '恢复失败')
    const summary = result.data || {}
    setStatus(`恢复完成：新增 ${summary.created || 0}，更新 ${summary.updated || 0}，删除 ${summary.removed || 0}。`)
  }
  catch (error) {
    setStatus(`恢复失败：${error.message}`, true)
  }
  finally {
    $('restore').disabled = false
  }
})

activePage().then(loadSettings)
