// Let a Sun-Panel page explicitly check whether this extension is available.
// The content script runs in an isolated world, so it relays the handshake
// through window.postMessage instead of exposing extension APIs to the page.
document.documentElement.setAttribute('data-sun-panel-extension', chrome.runtime.getManifest().version)

window.addEventListener('message', (event) => {
  const message = event.data
  if (!message || message.source !== 'sun-panel' || message.type !== 'SUN_PANEL_EXTENSION_PING')
    return

  window.postMessage({
    source: 'sun-panel-extension',
    type: 'SUN_PANEL_EXTENSION_PONG',
    requestId: message.requestId,
    version: chrome.runtime.getManifest().version,
  }, '*')
})
