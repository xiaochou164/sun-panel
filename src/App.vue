<script setup lang="ts">
import { watchEffect } from 'vue'
import { NConfigProvider } from 'naive-ui'
import { NaiveProvider } from '@/components/common'
import { useTheme } from '@/hooks/useTheme'
import { useLanguage } from '@/hooks/useLanguage'
import { usePanelState } from '@/store'

const { theme, themeOverrides, isDark } = useTheme()
const { language } = useLanguage()
const panelState = usePanelState()

function clamp(value: unknown, min: number, max: number, fallback: number) {
  const numeric = Number(value)
  return Number.isFinite(numeric) ? Math.min(max, Math.max(min, numeric)) : fallback
}

watchEffect(() => {
  const config = panelState.panelConfig || {}
  const root = document.documentElement
  const radius = clamp(config.uiRadius, 0, 30, 16)
  root.style.setProperty('--sp-ui-radius', `${radius}px`)
  root.style.setProperty('--sp-ui-radius-lg', `${Math.min(34, radius + 4)}px`)
  root.style.setProperty('--sp-ui-radius-sm', `${Math.max(0, radius - 3)}px`)
  root.style.setProperty('--sp-ui-radius-xs', `${Math.max(0, radius - 5)}px`)

  const opacity = clamp(config.controlOpacity, 0, 100, 40)
  const alpha = Math.min(1, Math.max(0, (opacity / 100) * (isDark.value ? 0.875 : 1)))
  root.style.setProperty('--sp-control-alpha', alpha.toFixed(3))
  root.style.setProperty('--sp-control-alpha-hover', Math.min(1, alpha + 0.3).toFixed(3))
})
</script>

<template>
  <NConfigProvider
    class="h-full"
    :theme="theme"
    :theme-overrides="themeOverrides"
    :locale="language"
  >
    <NaiveProvider>
      <RouterView />
    </NaiveProvider>
  </NConfigProvider>
</template>
