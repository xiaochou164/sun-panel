import type { GlobalThemeOverrides } from 'naive-ui'
import { computed, watch } from 'vue'
import { darkTheme, useOsTheme } from 'naive-ui'
import { useAppStore } from '@/store'

const light = {
  canvas: '#E2E8F0',
  surface: '#FFFFFF',
  border: '#D5DCE6',
  ink: '#111827',
  inkSecondary: '#4B5563',
  inkMuted: '#6B7280',
  accent: '#0F766E',
  accentHover: '#115E59',
  accentPressed: '#134E4A',
  accentTint: 'rgba(15, 118, 110, .10)',
  emerald: '#15803D',
  amber: '#B45309',
  crimson: '#B91C1C',
  input: '#FFFFFF',
  inputDisabled: 'rgba(15, 23, 42, .055)',
  placeholder: '#6B7280',
}

const dark = {
  canvas: '#0A0D12',
  surface: '#1E2530',
  border: 'rgba(255, 255, 255, .14)',
  ink: '#F3F6FA',
  inkSecondary: '#A8B3C4',
  inkMuted: '#7B8798',
  accent: '#2DD4BF',
  accentHover: '#5EEAD4',
  accentPressed: '#14B8A6',
  accentTint: 'rgba(45, 212, 191, .15)',
  emerald: '#4ADE80',
  amber: '#FBBF24',
  crimson: '#F87171',
  input: 'rgba(255, 255, 255, .06)',
  inputDisabled: 'rgba(255, 255, 255, .045)',
  placeholder: '#7B8798',
}

const fontFamily = '"Geist", "Satoshi", -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Microsoft YaHei", sans-serif'
const fontFamilyMono = '"Geist Mono", "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace'

export function useTheme() {
  const appStore = useAppStore()
  const OsTheme = useOsTheme()

  const isDark = computed(() => {
    if (appStore.theme === 'auto')
      return OsTheme.value === 'dark'
    return appStore.theme === 'dark'
  })

  const theme = computed(() => isDark.value ? darkTheme : undefined)

  const themeOverrides = computed<GlobalThemeOverrides>(() => {
    const c = isDark.value ? dark : light
    return {
      common: {
        primaryColor: c.accent,
        primaryColorHover: c.accentHover,
        primaryColorPressed: c.accentPressed,
        primaryColorSuppl: c.accent,
        infoColor: c.accent,
        successColor: c.emerald,
        warningColor: c.amber,
        errorColor: c.crimson,
        textColorBase: c.ink,
        textColor1: c.ink,
        textColor2: c.inkSecondary,
        textColor3: c.inkMuted,
        bodyColor: c.canvas,
        cardColor: c.surface,
        modalColor: c.surface,
        popoverColor: c.surface,
        tableColor: c.surface,
        borderColor: c.border,
        dividerColor: c.border,
        borderRadius: '13px',
        borderRadiusSmall: '11px',
        fontFamily,
        fontFamilyMono,
        fontSize: '14px',
        inputColor: c.input,
        inputColorDisabled: c.inputDisabled,
        placeholderColor: c.placeholder,
        hoverColor: c.accentTint,
        pressedColor: c.accentTint,
        closeColorHover: c.accentTint,
        closeColorPressed: c.accentTint,
        closeIconColor: c.inkSecondary,
        closeIconColorHover: c.ink,
        closeIconColorPressed: c.ink,
        boxShadow1: isDark.value ? '0 3px 10px rgba(0, 0, 0, .38)' : '0 2px 6px rgba(15, 23, 42, .06)',
        boxShadow2: isDark.value ? '0 10px 26px rgba(0, 0, 0, .5)' : '0 8px 20px rgba(15, 23, 42, .1)',
        boxShadow3: isDark.value ? '0 20px 48px rgba(0, 0, 0, .62)' : '0 18px 40px rgba(15, 23, 42, .14)',
      },
    }
  })

  watch(
    () => isDark.value,
    (darkMode) => {
      document.documentElement.classList.toggle('dark', darkMode)
    },
    { immediate: true },
  )

  return { theme, themeOverrides, isDark }
}
