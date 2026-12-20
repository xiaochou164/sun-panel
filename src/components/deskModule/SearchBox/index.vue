<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { NAvatar, NCheckbox, NDropdown } from 'naive-ui'
import { LineIcon } from '@/components/common'
import { useModuleConfig } from '@/store/modules'
import SvgSrcBaidu from '@/assets/search_engine_svg/baidu.svg'
import SvgSrcBing from '@/assets/search_engine_svg/bing.svg'
import SvgSrcGoogle from '@/assets/search_engine_svg/google.svg'

withDefaults(defineProps<{
  background?: string
  textColor?: string
}>(), {
  background: '',
  textColor: '',
})

const emits = defineEmits(['itemSearch'])

interface State {
  currentSearchEngine: DeskModule.SearchBox.SearchEngine
  searchEngineList: DeskModule.SearchBox.SearchEngine[]
  newWindowOpen: boolean
}

const moduleConfigName = 'deskModuleSearchBox'
const moduleConfig = useModuleConfig()
const searchTerm = ref('')
const isFocused = ref(false)
const searchSelectListShow = ref(false)
const inputRef = ref<HTMLInputElement | null>(null)
const imeComposing = ref(false)
const defaultSearchEngineList = ref<DeskModule.SearchBox.SearchEngine[]>([
  {
    iconSrc: SvgSrcGoogle,
    title: 'Google',
    url: 'https://www.google.com/search?q=%s',
  },
  {
    iconSrc: SvgSrcBaidu,
    title: 'Baidu',
    url: 'https://www.baidu.com/s?wd=%s',
  },
  {
    iconSrc: SvgSrcBing,
    title: 'Bing',
    url: 'https://www.bing.com/search?q=%s',
  },
])

const defaultState: State = {
  currentSearchEngine: defaultSearchEngineList.value[0],
  searchEngineList: [...defaultSearchEngineList.value],
  newWindowOpen: false,
}

const state = ref<State>({ ...defaultState })

const engineOptions = ref<Array<{ label: string, key: string, icon: string }>>([])

function rebuildEngineOptions() {
  engineOptions.value = state.value.searchEngineList.map((engine, index) => ({
    label: engine.title,
    key: String(index),
    icon: engine.iconSrc || SvgSrcGoogle,
  }))
}

const onFocus = (): void => {
  isFocused.value = true
}

const onBlur = (): void => {
  isFocused.value = false
}

function handleEngineSelect(key: string | number) {

  const engine = state.value.searchEngineList[Number(key)]
  if (!engine)
    return
  handleEngineUpdate(engine)
}

function handleEngineUpdate(engine: DeskModule.SearchBox.SearchEngine) {
  state.value.currentSearchEngine = engine
  moduleConfig.saveToCloud(moduleConfigName, state.value)
  searchSelectListShow.value = false
}

function replaceOrAppendKeywordToUrl(url: string, keyword: string) {
  if (url.includes('%s'))
    return url.replace('%s', encodeURIComponent(keyword))
  return url + (keyword ? encodeURIComponent(keyword) : '')
}

function handleSearchClick() {
  if (!searchTerm.value.trim())
    return
  const url = state.value.currentSearchEngine.url
  const fullUrl = replaceOrAppendKeywordToUrl(url, searchTerm.value.trim())
  handleClearSearchTerm()
  // Keep the panel layout intact while opening search results separately.
  window.open(fullUrl, '_blank', 'noopener,noreferrer')
}

const handleItemSearch = () => {
  emits('itemSearch', searchTerm.value)
}

function handleInput() {
  if (!imeComposing.value)
    handleItemSearch()
}

function handleCompositionStart() {
  imeComposing.value = true
}

function handleCompositionEnd() {
  imeComposing.value = false
  handleItemSearch()
}

function handleKeydown(event: KeyboardEvent) {
  if (event.isComposing || imeComposing.value)
    return
  if (event.key === 'Enter') {
    handleSearchClick()
    return
  }
  if (event.key === 'Escape') {
    handleClearSearchTerm()
    event.target instanceof HTMLInputElement && event.target.blur()
  }
}

function handleClearSearchTerm() {
  searchTerm.value = ''
  emits('itemSearch', searchTerm.value)
}

function handleGlobalKeydown(event: KeyboardEvent) {
  const target = event.target as HTMLElement | null
  const isTypingTarget = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
  if (event.key === '/' && !isTypingTarget && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault()
    inputRef.value?.focus()
  }
}

onMounted(() => {
  document.addEventListener('keydown', handleGlobalKeydown)
  moduleConfig.getValueByNameFromCloud<State>(moduleConfigName).then(({ code, data }) => {
    if (code === 0 && data) {
      const savedEngines = data.searchEngineList || []
      const customEngines = savedEngines.filter(e => e.isCustom)
      data.searchEngineList = [...defaultSearchEngineList.value, ...customEngines]
      if (!data.currentSearchEngine || !data.searchEngineList.find(e => e.title === data.currentSearchEngine.title))
        data.currentSearchEngine = data.searchEngineList[0]
      state.value = data
    }
    else {
      state.value = { ...defaultState, searchEngineList: [...defaultSearchEngineList.value] }
    }
    rebuildEngineOptions()
  })
})

onBeforeUnmount(() => {
  document.removeEventListener('keydown', handleGlobalKeydown)
})
</script>

<template>
  <div class="search-box w-full">
    <div class="search-shell">
      <NDropdown
        trigger="click"
        placement="bottom-start"
        content-class="sp-engine-popover"
        :options="engineOptions"
        :show-arrow="true"
        @select="handleEngineSelect"
      >
        <button type="button" class="search-engine" :title="state.currentSearchEngine.title" :aria-label="$t('ange.home.searchEngine')">
          <NAvatar :src="state.currentSearchEngine.iconSrc" style="background-color: transparent;" :size="20" round />
          <LineIcon name="chevron-down" :size="12" class="search-engine-chevron" />
        </button>
      </NDropdown>

      <input
        ref="inputRef"
        v-model="searchTerm"
        class="search-input"
        type="text"
        :placeholder="$t('deskModule.searchBox.inputPlaceholder')"
        :aria-label="$t('deskModule.searchBox.inputPlaceholder')"
        @focus="onFocus"
        @blur="onBlur"
        @input="handleInput"
        @compositionstart="handleCompositionStart"
        @compositionend="handleCompositionEnd"
        @keydown="handleKeydown"
      >

      <button v-if="searchTerm !== ''" type="button" class="search-action" :title="$t('common.reset')" :aria-label="$t('common.reset')" @click="handleClearSearchTerm">
        <LineIcon name="x" :size="15" />
      </button>
      <button type="button" class="search-action" :title="$t('common.search')" :aria-label="$t('common.search')" @click="handleSearchClick">
        <LineIcon name="search" :size="16" />
      </button>
    </div>

    <div v-if="searchSelectListShow" class="search-engine-panel">
      <div class="search-engine-panel-grid">
        <button
          v-for="item, index in state.searchEngineList"
          :key="index"
          type="button"
          class="search-engine-item"
          :class="{ active: item.title === state.currentSearchEngine.title }"
          :title="item.title"
          @click="handleEngineUpdate(item)"
        >
          <NAvatar :src="item.iconSrc || SvgSrcGoogle" style="background-color: transparent;" :size="20" round />
          <span>{{ item.title }}</span>
        </button>
      </div>
      <NCheckbox v-model:checked="state.newWindowOpen" @update:checked="moduleConfig.saveToCloud(moduleConfigName, state)">
        <span class="search-engine-panel-note">{{ $t('deskModule.searchBox.openWithNewOpen') }}</span>
      </NCheckbox>
    </div>
  </div>
</template>

<style scoped>
:global(.v-binder-follower-content:has(.sp-engine-popover)) {
  z-index: 3000;
}

:global(.sp-engine-popover) {
  margin-top: 6px;
  overflow: hidden;
  border-radius: var(--sp-ui-radius-sm);
  box-shadow: var(--sp-shadow-md);
}

.search-box {
  position: relative;
}

.search-shell {
  display: flex;
  align-items: center;
  gap: 4px;
  width: 100%;
  height: 42px;
  padding: 0 6px 0 4px;
  border: 1px solid var(--sp-bg-border);
  border-radius: var(--sp-ui-radius-pill);
  background: var(--sp-search-surface-bg);
  -webkit-backdrop-filter: var(--sp-search-surface-blur);
  backdrop-filter: var(--sp-search-surface-blur);
  box-shadow: var(--sp-shadow-sm);
  transition: border-color var(--sp-dur-fast) var(--sp-ease), box-shadow var(--sp-dur-fast) var(--sp-ease), background-color var(--sp-dur-fast) var(--sp-ease);
}

.search-shell:hover,
.search-shell:focus-within {
  background: var(--sp-search-surface-bg-hover);
  border-color: var(--sp-hover-border);
  box-shadow: var(--sp-control-hover-glow);
}

.search-engine {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 32px;
  padding: 0 6px 0 5px;
  border: 0;
  border-radius: var(--sp-ui-radius-pill);
  background: transparent;
  cursor: pointer;
  transition: background-color var(--sp-dur-fast) var(--sp-ease);
}

.search-engine:hover {
  background: var(--sp-control-subtle);
}

.search-engine-chevron {
  color: var(--sp-search-surface-ink-muted);
}

.search-input {
  flex: 1;
  min-width: 0;
  height: 100%;
  padding: 0 8px;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--sp-search-surface-ink);
  font-family: inherit;
  font-size: 13.5px;
}

.search-input::placeholder {
  color: var(--sp-search-surface-ink-muted);
}

.search-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: 0;
  border-radius: var(--sp-ui-radius-pill);
  background: transparent;
  color: var(--sp-search-surface-ink-muted);
  cursor: pointer;
  transition: background-color var(--sp-dur-fast) var(--sp-ease), color var(--sp-dur-fast) var(--sp-ease);
}

.search-action:hover {
  background: var(--sp-control-subtle);
  color: var(--sp-search-surface-ink);
}

.search-engine-panel {
  margin-top: 8px;
  padding: 10px;
  border: 1px solid var(--sp-bg-border);
  border-radius: var(--sp-ui-radius);
  background: var(--sp-control-bg);
  -webkit-backdrop-filter: var(--sp-control-blur);
  backdrop-filter: var(--sp-control-blur);
  box-shadow: var(--sp-shadow-md);
}

.search-engine-panel-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.search-engine-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 10px;
  border: 1px solid transparent;
  border-radius: var(--sp-ui-radius-sm);
  background: var(--sp-control-bg-hover);
  color: var(--sp-bg-text);
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: border-color var(--sp-dur-fast) var(--sp-ease), background-color var(--sp-dur-fast) var(--sp-ease);
}

.search-engine-item:hover {
  border-color: var(--sp-hover-border);
}

.search-engine-item.active {
  border-color: var(--sp-accent);
  background: var(--sp-accent-tint);
}

.search-engine-panel-note {
  color: var(--sp-bg-text-muted);
  font-size: 11.5px;
}

.search-engine-panel :deep(.n-checkbox__label) {
  color: var(--sp-bg-text-muted);
}
</style>
