<script setup lang="ts">
import { computed } from 'vue'
import { useAppStore } from '@/store'
import { useTheme } from '@/hooks/useTheme'
import { LineIcon } from '@/components/common'

const appStore = useAppStore()
const { isDark } = useTheme()

const themeOptions = computed(() => [
  { key: 'auto', label: 'ange.theme.system', icon: 'monitor', desc: 'ange.settings.themeAutoDesc' },
  { key: 'light', label: 'ange.theme.light', icon: 'sun', desc: 'ange.settings.themeLightDesc' },
  { key: 'dark', label: 'ange.theme.dark', icon: 'moon', desc: 'ange.settings.themeDarkDesc' },
])

const languageOptions = computed(() => [
  { key: 'zh-CN', label: 'ange.language.zhCN', sub: 'ange.settings.langZhSub' },
  { key: 'en-US', label: 'ange.language.enUS', sub: 'ange.settings.langEnSub' },
])

function setTheme(key: any) {
  appStore.setTheme(key)
}

function setLanguage(key: any) {
  appStore.setLanguage(key)
}
</script>

<template>
  <div class="tl-panel">
    <section class="tl-section">
      <header class="tl-section-head">
        <LineIcon name="monitor" :size="15" class="tl-section-icon" />
        <h3 class="tl-section-title">{{ $t('ange.settings.themeSection') }}</h3>
      </header>
      <p class="tl-section-desc">{{ $t('ange.settings.themeSectionDesc') }}</p>

      <div class="tl-cards">
        <button
          v-for="option in themeOptions"
          :key="option.key"
          type="button"
          class="tl-card"
          :class="{ active: appStore.theme === option.key }"
          @click="setTheme(option.key)"
        >
          <span class="tl-card-icon">
            <LineIcon :name="option.icon" :size="17" />
          </span>
          <span class="tl-card-body">
            <span class="tl-card-label">{{ $t(option.label) }}</span>
            <span class="tl-card-desc">{{ $t(option.desc) }}</span>
          </span>
          <span v-if="option.key === 'auto'" class="tl-card-live">{{ isDark ? $t('ange.theme.dark') : $t('ange.theme.light') }}</span>
          <span class="tl-card-check">
            <LineIcon name="circle-check" :size="16" />
          </span>
        </button>
      </div>
    </section>

    <section class="tl-section">
      <header class="tl-section-head">
        <LineIcon name="languages" :size="15" class="tl-section-icon" />
        <h3 class="tl-section-title">{{ $t('ange.settings.languageSection') }}</h3>
      </header>
      <p class="tl-section-desc">{{ $t('ange.settings.languageSectionDesc') }}</p>

      <div class="tl-cards">
        <button
          v-for="option in languageOptions"
          :key="option.key"
          type="button"
          class="tl-card"
          :class="{ active: appStore.language === option.key }"
          @click="setLanguage(option.key)"
        >
          <span class="tl-card-icon">
            <span class="tl-card-glyph">{{ option.key === 'zh-CN' ? '中' : 'EN' }}</span>
          </span>
          <span class="tl-card-body">
            <span class="tl-card-label">{{ $t(option.label) }}</span>
            <span class="tl-card-desc">{{ $t(option.sub) }}</span>
          </span>
          <span class="tl-card-check">
            <LineIcon name="circle-check" :size="16" />
          </span>
        </button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.tl-panel {
  display: flex;
  flex-direction: column;
  gap: 22px;
}

.tl-section-head {
  display: flex;
  align-items: center;
  gap: 7px;
}

.tl-section-icon {
  color: var(--sp-accent);
}

.tl-section-title {
  margin: 0;
  color: var(--sp-ink);
  font-size: 13.5px;
  font-weight: 650;
  letter-spacing: -.01em;
}

.tl-section-desc {
  margin: 5px 0 0;
  color: var(--sp-ink-muted);
  font-size: 11.5px;
  line-height: 1.6;
}

.tl-cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 8px;
  margin-top: 10px;
}

.tl-card {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 11px 12px;
  border: 1px solid var(--sp-modal-muted-border);
  border-radius: var(--sp-ui-radius-sm);
  background: var(--sp-modal-muted);
  text-align: left;
  cursor: pointer;
  transition: border-color var(--sp-dur-fast) var(--sp-ease), background-color var(--sp-dur-fast) var(--sp-ease), box-shadow var(--sp-dur-fast) var(--sp-ease);
}

.tl-card:hover {
  border-color: var(--sp-hover-border);
  background: var(--sp-modal-card);
}

.tl-card.active {
  border-color: var(--sp-accent);
  background: var(--sp-modal-card-active);
}

.tl-card-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  border-radius: 10px;
  background: var(--sp-modal-nav-hover);
  color: var(--sp-ink-secondary);
  transition: background-color var(--sp-dur-fast) var(--sp-ease), color var(--sp-dur-fast) var(--sp-ease);
}

.tl-card.active .tl-card-icon {
  background: var(--sp-accent-tint);
  color: var(--sp-accent);
}

.tl-card-glyph {
  font-size: 12px;
  font-weight: 700;
  letter-spacing: .02em;
}

.tl-card-body {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.tl-card-label {
  color: var(--sp-ink);
  font-size: 12.5px;
  font-weight: 600;
}

.tl-card-desc {
  color: var(--sp-ink-muted);
  font-size: 11px;
  line-height: 1.45;
}

.tl-card-live {
  margin-left: auto;
  flex-shrink: 0;
  color: var(--sp-ink-muted);
  font-size: 10.5px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: var(--sp-ui-radius-pill);
  background: var(--sp-modal-nav-hover);
}

.tl-card-check {
  position: absolute;
  top: 8px;
  right: 8px;
  color: var(--sp-accent);
  opacity: 0;
  transform: scale(.8);
  transition: opacity var(--sp-dur-fast) var(--sp-ease), transform var(--sp-dur-fast) var(--sp-ease);
}

.tl-card.active .tl-card-check {
  opacity: 1;
  transform: scale(1);
}
</style>
