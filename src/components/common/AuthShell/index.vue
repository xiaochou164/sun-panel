<script setup lang="ts">
import { computed, h, onMounted, ref } from 'vue'
import { NDropdown } from 'naive-ui'
import { LineIcon } from '@/components/common'
import { useAppStore } from '@/store'
import { useTheme } from '@/hooks/useTheme'
import { t } from '@/locales'
import defaultBackground from '@/assets/defaultBackground.webp'

withDefaults(defineProps<{
  subtitle: string
  showPublicLink?: boolean
}>(), {
  showPublicLink: true,
})

const appStore = useAppStore()
const { isDark } = useTheme()
const panelConfig = ref<Partial<Panel.panelConfig>>({})
const publicAvailable = ref(false)

onMounted(async () => {
  try {
    const response = await fetch('/api/panel/userConfig/get', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    })
    if (!response.ok)
      return
    const result = await response.json()
    if (result?.code === 0 && result.data?.panel) {
      panelConfig.value = result.data.panel
      publicAvailable.value = true
    }
  }
  catch {
    // The login page must stay usable when the public wallpaper is unavailable.
  }
})

const brandText = computed(() => panelConfig.value.logoText || t('common.appName'))
const cleanCanvas = computed(() => Boolean(panelConfig.value.cleanCanvas))
const backgroundImage = computed(() => panelConfig.value.backgroundImageSrc || defaultBackground)
const backgroundBlur = computed(() => {
  const value = Number(panelConfig.value.backgroundBlur)
  return Number.isFinite(value) ? Math.min(40, Math.max(0, value)) : 0
})
const mask = computed(() => {
  const fallback = panelConfig.value.backgroundMaskNumber
  const value = isDark.value
    ? (panelConfig.value.backgroundMaskDark ?? fallback ?? 0.6)
    : (panelConfig.value.backgroundMaskLight ?? fallback ?? 0.35)
  const numeric = Number(value)
  return Number.isFinite(numeric) ? Math.min(1, Math.max(0, numeric)) : 0.4
})

const themeOptions = computed(() => [
  { label: t('ange.theme.system'), key: 'auto', icon: () => h(LineIcon, { name: 'monitor', size: 15 }) },
  { label: t('ange.theme.light'), key: 'light', icon: () => h(LineIcon, { name: 'sun', size: 15 }) },
  { label: t('ange.theme.dark'), key: 'dark', icon: () => h(LineIcon, { name: 'moon', size: 15 }) },
])
const themeKey = computed(() => appStore.theme === 'auto' ? 'system' : appStore.theme)
const currentThemeIcon = computed(() => {
  if (appStore.theme === 'auto')
    return isDark.value ? 'moon' : 'monitor'
  return appStore.theme === 'dark' ? 'moon' : 'sun'
})
const themeText = computed(() => t(`ange.theme.${themeKey.value}`))
const themeAria = computed(() => `${t('ange.theme.label')}：${themeText.value}`)

const languageOptions = computed(() => [
  { label: t('ange.language.zhCN'), key: 'zh-CN' },
  { label: t('ange.language.enUS'), key: 'en-US' },
])
const languageText = computed(() => appStore.language === 'zh-CN' ? t('ange.language.zhCN') : t('ange.language.enUS'))
const languageAria = computed(() => `${t('ange.language.label')}：${languageText.value}`)

function handleThemeSelect(key: 'auto' | 'light' | 'dark') {
  appStore.setTheme(key)
}

function handleLanguageSelect(key: 'zh-CN' | 'en-US') {
  appStore.setLanguage(key)
}
</script>

<template>
  <div class="auth-shell" :class="{ 'is-clean': cleanCanvas }">
    <img
      v-if="!cleanCanvas"
      class="auth-bg-img"
      :src="backgroundImage"
      alt=""
      draggable="false"
      :style="{ filter: `blur(${backgroundBlur}px)` }"
    >
    <div class="auth-mask" :style="{ background: cleanCanvas ? 'var(--sp-canvas)' : `rgba(0, 0, 0, ${mask})` }" />
    <div class="auth-glow" aria-hidden="true" />

    <main class="auth-main">
      <section class="auth-card">
        <header class="auth-toolbar">
          <NDropdown
            trigger="click"
            placement="bottom-start"
            :options="themeOptions"
            :value="appStore.theme"
            @select="handleThemeSelect"
          >
            <button type="button" class="auth-ctrl" :aria-label="themeAria" :title="themeAria">
              <LineIcon :name="currentThemeIcon" :size="14" />
              <span class="auth-ctrl-text">{{ themeText }}</span>
              <LineIcon name="chevron-down" :size="13" class="auth-ctrl-chevron" />
            </button>
          </NDropdown>
          <NDropdown
            trigger="click"
            placement="bottom-start"
            :options="languageOptions"
            :value="appStore.language"
            @select="handleLanguageSelect"
          >
            <button type="button" class="auth-ctrl" :aria-label="languageAria" :title="languageAria">
              <LineIcon name="languages" :size="14" />
              <span class="auth-ctrl-text">{{ languageText }}</span>
              <LineIcon name="chevron-down" :size="13" class="auth-ctrl-chevron" />
            </button>
          </NDropdown>
        </header>

        <div class="auth-brand">
          <span class="auth-mark" aria-hidden="true">
            <LineIcon name="sparkles" :size="24" :stroke-width="1.75" />
          </span>
          <h1 class="auth-brand-text">{{ brandText }}</h1>
          <p class="auth-subtitle">{{ subtitle }}</p>
        </div>

        <RouterLink v-if="showPublicLink && publicAvailable" to="/" class="auth-public">
          <LineIcon name="globe" :size="16" />
          <span>{{ $t('ange.auth.publicSpace') }}</span>
          <LineIcon name="arrow-right" :size="15" class="auth-public-arrow" />
        </RouterLink>

        <div v-if="showPublicLink && publicAvailable" class="auth-divider" role="separator" aria-label="OR">
          <span>OR</span>
        </div>

        <slot />
      </section>
    </main>

    <footer class="auth-footer">
      <span>Powered by</span>
      <a href="https://github.com/hslr-s/sun-panel" target="_blank" rel="noopener noreferrer">{{ brandText }}</a>
    </footer>
  </div>
</template>

<style scoped>
.auth-shell {
  position: relative;
  min-height: 100vh;
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 28px 20px 22px;
  overflow: hidden;
  isolation: isolate;
  background: var(--sp-canvas);
  color: var(--sp-ink);
}

.auth-bg-img {
  position: fixed;
  inset: -40px;
  width: calc(100% + 80px);
  height: calc(100% + 80px);
  object-fit: cover;
  z-index: -3;
  transform: scale(1.02);
  transition: filter .4s var(--sp-ease);
}

.auth-mask {
  position: fixed;
  inset: 0;
  z-index: -2;
  transition: background .3s var(--sp-ease);
}

.auth-glow {
  position: fixed;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  background:
    radial-gradient(48rem 34rem at 18% 8%, var(--sp-accent-tint), transparent 70%),
    radial-gradient(36rem 26rem at 86% 88%, var(--sp-accent-tint), transparent 72%);
  opacity: .9;
}

.auth-main {
  width: 100%;
  display: flex;
  justify-content: center;
  flex: 1;
  align-items: center;
  padding: 10px 0 22px;
}

.auth-card {
  position: relative;
  width: min(400px, 100%);
  padding: 20px 25px 26px;
  border: 1px solid var(--sp-border);
  border-radius: var(--sp-ui-radius);
  background: color-mix(in srgb, var(--sp-surface) 88%, transparent);
  box-shadow: var(--sp-shadow-modal);
  -webkit-backdrop-filter: blur(24px) saturate(1.25);
  backdrop-filter: blur(24px) saturate(1.25);
  animation: auth-card-in .55s var(--sp-ease) both;
}

@keyframes auth-card-in {
  from { opacity: 0; transform: translateY(14px) scale(.985); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}

.auth-toolbar {
  display: flex;
  align-items: center;
  gap: 2px;
  margin: 0 0 8px -7px;
}

.auth-ctrl {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  padding: 0 7px;
  border: 0;
  border-radius: var(--sp-ui-radius-xs);
  background: transparent;
  color: var(--sp-ink-secondary);
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  cursor: pointer;
  transition: background-color var(--sp-dur-fast) var(--sp-ease), color var(--sp-dur-fast) var(--sp-ease);
}

.auth-ctrl:hover {
  background: var(--sp-control-subtle);
  color: var(--sp-ink);
}

.auth-ctrl-text {
  max-width: 96px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.auth-ctrl-chevron {
  opacity: .55;
}

.auth-brand {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  margin: 2px 0 22px;
  text-align: center;
}

.auth-mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 46px;
  height: 46px;
  margin-bottom: 3px;
  border-radius: 14px;
  color: var(--sp-on-accent);
  background: linear-gradient(145deg, var(--sp-accent-hover), var(--sp-accent) 55%, var(--sp-accent-pressed));
  box-shadow: 0 8px 22px var(--sp-accent-ring);
}

.auth-brand-text {
  margin: 0;
  color: var(--sp-ink);
  font-size: 24px;
  font-weight: 650;
  letter-spacing: -.035em;
  line-height: 1.2;
}

.auth-subtitle {
  max-width: 290px;
  margin: 0;
  color: var(--sp-ink-secondary);
  font-size: 12.5px;
  line-height: 1.65;
}

.auth-public {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 38px;
  padding: 0 12px;
  border: 1px solid var(--sp-border);
  border-radius: var(--sp-ui-radius-xs);
  background: var(--sp-control-bg);
  color: var(--sp-ink-secondary);
  font-size: 12.5px;
  font-weight: 550;
  text-decoration: none;
  transition: border-color var(--sp-dur-fast) var(--sp-ease), background-color var(--sp-dur-fast) var(--sp-ease), color var(--sp-dur-fast) var(--sp-ease), box-shadow var(--sp-dur-fast) var(--sp-ease);
}

.auth-public:hover {
  border-color: var(--sp-hover-border);
  background: var(--sp-control-bg-hover);
  color: var(--sp-ink);
  box-shadow: 0 0 0 3px var(--sp-accent-ring);
}

.auth-public-arrow {
  margin-left: auto;
  opacity: .7;
}

.auth-divider {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 14px 0;
  color: var(--sp-ink-muted);
  font-size: 10px;
  font-weight: 650;
  letter-spacing: .16em;
}

.auth-divider::before,
.auth-divider::after {
  content: '';
  flex: 1;
  height: 1px;
  background: var(--sp-border);
}

.auth-footer {
  display: flex;
  align-items: center;
  gap: 5px;
  color: var(--sp-bg-text-muted);
  font-size: 11px;
  letter-spacing: .01em;
  text-shadow: 0 1px 8px rgba(0, 0, 0, .35);
}

.auth-shell.is-clean .auth-footer {
  color: var(--sp-ink-muted);
  text-shadow: none;
}

.auth-footer a {
  color: inherit;
  text-decoration: none;
  transition: color var(--sp-dur-fast) var(--sp-ease);
}

.auth-footer a:hover {
  color: var(--sp-accent);
}

:deep(.auth-form) {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

:deep(.auth-field) {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

:deep(.auth-label) {
  color: var(--sp-ink-secondary);
  font-size: 12px;
  font-weight: 600;
  letter-spacing: .01em;
}

:deep(.auth-input-wrap) {
  display: flex;
  align-items: center;
  gap: 9px;
  height: 42px;
  padding: 0 12px;
  border: 1px solid var(--sp-border);
  border-radius: var(--sp-ui-radius-xs);
  background: color-mix(in srgb, var(--sp-surface) 76%, transparent);
  color: var(--sp-ink-muted);
  transition: border-color var(--sp-dur-fast) var(--sp-ease), box-shadow var(--sp-dur-fast) var(--sp-ease), background-color var(--sp-dur-fast) var(--sp-ease);
}

:deep(.auth-input-wrap:hover) {
  border-color: var(--sp-border-strong);
}

:deep(.auth-input-wrap:focus-within) {
  border-color: var(--sp-accent);
  background: var(--sp-surface);
  box-shadow: 0 0 0 3px var(--sp-accent-ring);
}

:deep(.auth-input-wrap > svg) {
  flex-shrink: 0;
  color: var(--sp-ink-muted);
}

:deep(.auth-input-wrap input) {
  flex: 1;
  width: 100%;
  min-width: 0;
  height: 100%;
  padding: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--sp-ink);
  font-family: inherit;
  font-size: 14px;
}

:deep(.auth-input-wrap input::placeholder) {
  color: var(--sp-ink-muted);
}

:deep(.auth-input-wrap input:-webkit-autofill) {
  -webkit-text-fill-color: var(--sp-ink);
  transition: background-color 9999s ease-in-out 0s;
}

:deep(.auth-eye) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  margin-right: -5px;
  padding: 0;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--sp-ink-muted);
  cursor: pointer;
  transition: color var(--sp-dur-fast) var(--sp-ease), background-color var(--sp-dur-fast) var(--sp-ease);
}

:deep(.auth-eye:hover) {
  color: var(--sp-ink);
  background: var(--sp-control-subtle);
}

:deep(.auth-submit) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  height: 42px;
  margin-top: 4px;
  padding: 0 16px;
  border: 0;
  border-radius: var(--sp-ui-radius-xs);
  background: var(--sp-accent);
  color: var(--sp-on-accent);
  font-family: inherit;
  font-size: 13.5px;
  font-weight: 650;
  letter-spacing: .005em;
  cursor: pointer;
  transition: background-color var(--sp-dur-fast) var(--sp-ease), box-shadow var(--sp-dur-fast) var(--sp-ease), transform var(--sp-dur-fast) var(--sp-ease), opacity var(--sp-dur-fast) var(--sp-ease);
}

:deep(.auth-submit:hover:not(:disabled)) {
  background: var(--sp-accent-hover);
  box-shadow: 0 0 0 3px var(--sp-accent-ring);
}

:deep(.auth-submit:active:not(:disabled)) {
  transform: translateY(1px);
}

:deep(.auth-submit:disabled) {
  cursor: not-allowed;
  opacity: .65;
}

:deep(.auth-spinner) {
  width: 14px;
  height: 14px;
  border: 2px solid color-mix(in srgb, currentColor 35%, transparent);
  border-top-color: currentColor;
  border-radius: 999px;
  animation: auth-spin .7s linear infinite;
}

@keyframes auth-spin {
  to { transform: rotate(360deg); }
}

:deep(.auth-error) {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  padding: 9px 11px;
  border: 1px solid color-mix(in srgb, var(--sp-crimson) 30%, transparent);
  border-radius: var(--sp-ui-radius-xs);
  background: color-mix(in srgb, var(--sp-crimson) 9%, transparent);
  color: var(--sp-crimson);
  font-size: 12px;
  line-height: 1.5;
}

:deep(.auth-divider) {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 2px 0;
  color: var(--sp-ink-muted);
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: .12em;
  text-transform: uppercase;
}

:deep(.auth-divider::before),
:deep(.auth-divider::after) {
  content: '';
  flex: 1;
  height: 1px;
  background: var(--sp-border);
}

:deep(.auth-sso) {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
}

:deep(.auth-sso-btn) {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 34px;
  padding: 0 13px;
  border: 1px solid var(--sp-border);
  border-radius: var(--sp-ui-radius-xs);
  background: var(--sp-surface);
  color: var(--sp-ink-secondary);
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: border-color var(--sp-dur-fast) var(--sp-ease), color var(--sp-dur-fast) var(--sp-ease), box-shadow var(--sp-dur-fast) var(--sp-ease);
}

:deep(.auth-sso-btn:hover) {
  border-color: var(--sp-hover-border);
  color: var(--sp-ink);
  box-shadow: 0 0 0 3px var(--sp-accent-ring);
}

:deep(.auth-hint) {
  margin: 2px 0 0;
  color: var(--sp-ink-muted);
  font-size: 11.5px;
  line-height: 1.65;
}

@media (max-width: 520px) {
  .auth-shell {
    padding: 18px 14px 16px;
    justify-content: flex-start;
  }

  .auth-main {
    padding: 12px 0 18px;
    align-items: flex-start;
  }

  .auth-card {
    padding: 18px 18px 22px;
    border-radius: var(--sp-ui-radius);
  }

  .auth-brand-text {
    font-size: 22px;
  }
}
</style>
