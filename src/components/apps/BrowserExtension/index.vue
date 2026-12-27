<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { NButton } from 'naive-ui'
import { LineIcon } from '@/components/common'

const status = ref<'checking' | 'installed' | 'missing'>('checking')
const version = ref('')
let requestId = ''
let timer: ReturnType<typeof setTimeout> | undefined

function detect() {
  if (timer)
    clearTimeout(timer)

  status.value = 'checking'
  version.value = ''
  requestId = `sun-panel-${Date.now()}-${Math.random().toString(16).slice(2)}`
  window.postMessage({ source: 'sun-panel', type: 'SUN_PANEL_EXTENSION_PING', requestId }, '*')
  timer = setTimeout(() => {
    status.value = 'missing'
  }, 900)
}

function handleMessage(event: MessageEvent) {
  if (event.source !== window)
    return
  const message = event.data
  if (message?.source !== 'sun-panel-extension' || message.type !== 'SUN_PANEL_EXTENSION_PONG' || message.requestId !== requestId)
    return

  if (timer)
    clearTimeout(timer)
  version.value = typeof message.version === 'string' ? message.version : ''
  status.value = 'installed'
}

onMounted(() => {
  window.addEventListener('message', handleMessage)
  detect()
})

onBeforeUnmount(() => {
  window.removeEventListener('message', handleMessage)
  if (timer)
    clearTimeout(timer)
})
</script>

<template>
  <div class="extension-panel">
    <section class="sp-panel-section">
      <header class="sp-panel-head">
        <LineIcon name="puzzle" :size="15" class="sp-panel-head-icon" />
        <h3 class="sp-panel-title">{{ $t('ange.settings.browserExtension') }}</h3>
      </header>
      <div class="extension-status-row">
        <div>
          <div class="sp-field-label">{{ $t('ange.settings.browserExtensionStatus') }}</div>
          <div class="extension-status-value" :class="`is-${status}`">
            <span class="extension-status-dot" />
            <span v-if="status === 'checking'">{{ $t('ange.settings.browserExtensionChecking') }}</span>
            <span v-else-if="status === 'installed'">{{ $t('ange.settings.browserExtensionInstalled', { version: version || '?' }) }}</span>
            <span v-else>{{ $t('ange.settings.browserExtensionMissing') }}</span>
          </div>
        </div>
        <NButton size="small" secondary :loading="status === 'checking'" @click="detect">
          {{ $t('ange.settings.browserExtensionDetect') }}
        </NButton>
      </div>
      <div class="extension-sync-row">
        <div>
          <div class="sp-field-label">{{ $t('ange.settings.browserExtensionSync') }}</div>
          <p class="extension-sync-hint">{{ $t('ange.settings.browserExtensionSyncHint') }}</p>
        </div>
        <span class="extension-sync-badge" :class="`is-${status}`">
          {{ status === 'installed' ? $t('ange.settings.browserExtensionSyncReady') : $t('ange.settings.browserExtensionSyncUnavailable') }}
        </span>
      </div>
      <p class="extension-hint">{{ $t('ange.settings.browserExtensionHint') }}</p>
    </section>
  </div>
</template>

<style scoped>
.extension-panel { display: flex; flex-direction: column; gap: 18px; }
.sp-panel-section {
  border: 1px solid var(--sp-modal-muted-border);
  border-radius: var(--sp-ui-radius);
  background: var(--sp-modal-muted);
  padding: 13px 14px;
}
.sp-panel-head { display: flex; align-items: center; gap: 7px; margin-bottom: 10px; }
.sp-panel-head-icon { color: var(--sp-accent); }
.sp-panel-title { margin: 0; color: var(--sp-ink); font-size: 13px; font-weight: 650; }
.sp-field-label { color: var(--sp-ink-secondary); font-size: 11.5px; font-weight: 600; }
.extension-status-row { display: flex; align-items: center; justify-content: space-between; gap: 14px; }
.extension-status-value { display: inline-flex; align-items: center; gap: 7px; margin-top: 4px; color: var(--sp-ink-secondary); font-size: 12px; }
.extension-status-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--sp-ink-muted); }
.extension-status-value.is-installed { color: #208b57; }
.extension-status-value.is-installed .extension-status-dot { background: #28b66f; }
.extension-status-value.is-missing { color: var(--sp-ink-muted); }
.extension-status-value.is-checking .extension-status-dot { background: var(--sp-accent); }
.extension-sync-row { display: flex; align-items: center; justify-content: space-between; gap: 14px; margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--sp-modal-muted-border); }
.extension-sync-hint { margin: 4px 0 0; color: var(--sp-ink-muted); font-size: 11px; line-height: 1.45; }
.extension-sync-badge { flex: 0 0 auto; border-radius: 999px; padding: 3px 8px; color: var(--sp-ink-muted); background: var(--sp-modal-muted); font-size: 10px; font-weight: 600; }
.extension-sync-badge.is-installed { color: #208b57; }
.extension-hint { margin: 10px 0 0; color: var(--sp-ink-muted); font-size: 11px; line-height: 1.5; }
</style>
