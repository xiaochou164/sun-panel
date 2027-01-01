<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import type { UploadFileInfo } from 'naive-ui'
import { NAvatar, NButton, NColorPicker, NInput, NModal, NPopconfirm, NSelect, NSlider, NSwitch, NUpload, NUploadDragger, useMessage } from 'naive-ui'
import { LineIcon } from '@/components/common'
import { useAuthStore, usePanelState } from '@/store'
import { set as setUserConfig } from '@/api/panel/userConfig'
import { PanelPanelConfigStyleEnum } from '@/enums/panel'
import { t } from '@/locales'
import { useModuleConfig } from '@/store/modules'

import SvgSrcBing from '@/assets/search_engine_svg/bing.svg'
import SvgSrcGoogle from '@/assets/search_engine_svg/google.svg'

const authStore = useAuthStore()
const panelState = usePanelState()
const ms = useMessage()
const showWallpaperInput = ref(false)
const bingLoading = ref(false)

const isSaveing = ref(false)

// Custom Search Engine State
const moduleConfigName = 'deskModuleSearchBox'
const moduleConfig = useModuleConfig()
const showManageSearchEngineModal = ref(false)

const defaultSearchEngineList = ref<DeskModule.SearchBox.SearchEngine[]>([
  { iconSrc: SvgSrcGoogle, title: 'Google', url: 'https://www.google.com/search?q=%s' },
  { iconSrc: SvgSrcBing, title: 'Bing', url: 'https://www.bing.com/search?q=%s' },
])

const searchBoxState = ref<any>({
  currentSearchEngine: defaultSearchEngineList.value[0],
  searchEngineList: [...defaultSearchEngineList.value],
  newWindowOpen: false,
})

const newEngine = ref<DeskModule.SearchBox.SearchEngine>({
  title: '',
  url: '',
  iconSrc: '',
  isCustom: true,
})

const editingIndex = ref<number>(-1)

async function handleUseBingWallpaper() {
  bingLoading.value = true
  try {
    const res = await fetch('/api/openness/bingWallpaper')
    const data = await res.json()
    if (data.code === 0 && data.data?.url) {
      panelState.panelConfig.backgroundImageSrc = data.data.url
      ms.success(t('ange.settings.bingSet'))
    }
    else {
      ms.error(t('ange.settings.bingFail', { message: data.msg || '' }))
    }
  }
  catch {
    ms.error(t('ange.settings.bingFail', { message: '' }))
  }
  finally {
    bingLoading.value = false
  }
}

const iconTypeOptions = [
  { label: t('apps.baseSettings.detailIcon'), value: PanelPanelConfigStyleEnum.info },
  { label: t('apps.baseSettings.smallIcon'), value: PanelPanelConfigStyleEnum.icon },
]

const maxWidthUnitOption = [
  { label: 'px', value: 'px' },
  { label: '%', value: '%' },
]

function clamp(value: number | undefined, min: number, max: number, fallback: number) {
  const numeric = Number(value)
  if (!Number.isFinite(numeric))
    return fallback
  return Math.min(max, Math.max(min, Math.round(numeric)))
}

function normalizeBingInterval(value: string) {
  const interval = Number(value)
  panelState.panelConfig.bingAutoRotateInterval = Number.isFinite(interval)
    ? Math.max(1, Math.floor(interval))
    : 60
}

watch(panelState.panelConfig, () => {
  if (!isSaveing.value) {
    isSaveing.value = true
    setTimeout(() => {
      panelState.recordState()
      isSaveing.value = false
      uploadCloud()
    }, 1000)
  }
})

function handleUploadBackgroundFinish({
  file,
  event,
}: {
  file: UploadFileInfo
  event?: ProgressEvent
}) {
  const res = JSON.parse((event?.target as XMLHttpRequest).response)
  panelState.panelConfig.backgroundImageSrc = res.data.imageUrl
  return file
}

function uploadCloud() {
  // keep numbers sane before saving
  panelState.panelConfig.uiRadius = clamp(panelState.panelConfig.uiRadius, 0, 30, 16)
  panelState.panelConfig.controlOpacity = clamp(panelState.panelConfig.controlOpacity, 0, 100, 40)
  panelState.panelConfig.backgroundBlur = clamp(panelState.panelConfig.backgroundBlur, 0, 40, 0)
  panelState.panelConfig.marginTop = clamp(panelState.panelConfig.marginTop, 0, 160, 35)
  panelState.panelConfig.marginBottom = clamp(panelState.panelConfig.marginBottom, 0, 160, 35)
  panelState.panelConfig.marginX = clamp(panelState.panelConfig.marginX, 0, 160, 50)

  setUserConfig({ panel: panelState.panelConfig }).then((res) => {
    if (res.code === 0)
      ms.success(t('apps.baseSettings.configSaved'))
    else
      ms.error(t('apps.baseSettings.configFailed', { message: res.msg }))
  })
}

function resetPanelConfig() {
  panelState.resetPanelConfig()
  uploadCloud()
}

// Custom Search Engine Logic
function openManageSearchEngines() {
  moduleConfig.getValueByNameFromCloud<any>(moduleConfigName).then(({ code, data }) => {
    if (code === 0 && data) {
      const savedEngines = data.searchEngineList || []
      const customEngines = savedEngines.filter((e: any) => e.isCustom)
      data.searchEngineList = [...defaultSearchEngineList.value, ...customEngines]
      const defaultCurrent = defaultSearchEngineList.value.find(e => e.title === data.currentSearchEngine?.title)
      if (defaultCurrent)
        data.currentSearchEngine = defaultCurrent
      searchBoxState.value = data
    }
  })
  showManageSearchEngineModal.value = true
}

function handleAddCustomEngine() {
  if (!newEngine.value.title || !newEngine.value.url) {
    ms.error(t('ange.settings.engineRequired'))
    return
  }

  if (editingIndex.value !== -1) {
    searchBoxState.value.searchEngineList[editingIndex.value] = { ...newEngine.value, isCustom: true }
    ms.success(t('ange.common.saved'))
  }
  else {
    searchBoxState.value.searchEngineList.push({ ...newEngine.value, isCustom: true })
    ms.success(t('ange.common.saved'))
  }

  moduleConfig.saveToCloud(moduleConfigName, searchBoxState.value)
  handleCancelEditEngine()
}

function handleEditCustomEngine(index: number) {
  editingIndex.value = index
  newEngine.value = { ...searchBoxState.value.searchEngineList[index] }
}

function handleCancelEditEngine() {
  editingIndex.value = -1
  newEngine.value = { title: '', url: '', iconSrc: '', isCustom: true }
}

function handleSetDefaultEngine(item: any) {
  searchBoxState.value.currentSearchEngine = item
  moduleConfig.saveToCloud(moduleConfigName, searchBoxState.value)
  ms.success(t('ange.settings.engineDefaultSet'))
}

function handleDeleteCustomEngine(index: number) {
  searchBoxState.value.searchEngineList.splice(index, 1)
  const isCurrentDeleted = !searchBoxState.value.searchEngineList.find((e: any) => e.title === searchBoxState.value.currentSearchEngine.title)
  if (isCurrentDeleted && defaultSearchEngineList.value.length > 0)
    searchBoxState.value.currentSearchEngine = defaultSearchEngineList.value[0]
  moduleConfig.saveToCloud(moduleConfigName, searchBoxState.value)
}

onMounted(() => {
  // nothing to preload; config comes from the store
})
</script>

<template>
  <div class="style-panel">
    <!-- 外观 -->
    <section class="sp-panel-section">
      <header class="sp-panel-head">
        <LineIcon name="paintbrush" :size="15" class="sp-panel-head-icon" />
        <h3 class="sp-panel-title">{{ $t('ange.settings.appearance') }}</h3>
      </header>

      <div class="sp-panel-grid">
        <div class="sp-field">
          <label class="sp-field-label">{{ $t('ange.settings.uiRadius') }}</label>
          <div class="sp-field-value">{{ panelState.panelConfig.uiRadius }}px</div>
          <NSlider v-model:value="panelState.panelConfig.uiRadius" :min="0" :max="30" :step="1" />
        </div>
        <div class="sp-field">
          <label class="sp-field-label">{{ $t('ange.settings.controlOpacity') }}</label>
          <div class="sp-field-value">{{ panelState.panelConfig.controlOpacity }}%</div>
          <NSlider v-model:value="panelState.panelConfig.controlOpacity" :min="0" :max="100" :step="5" />
        </div>
        <div class="sp-field">
          <label class="sp-field-label">{{ $t('ange.settings.iconBackgroundOpacity') }}</label>
          <div class="sp-field-value">{{ panelState.panelConfig.iconBackgroundOpacity ?? 12 }}%</div>
          <NSlider v-model:value="panelState.panelConfig.iconBackgroundOpacity" :min="0" :max="100" :step="1" />
        </div>
        <div class="sp-field">
          <label class="sp-field-label">{{ $t('ange.settings.cleanCanvas') }}</label>
          <div class="sp-field-value">{{ $t('ange.settings.cleanCanvasDesc') }}</div>
          <NSwitch v-model:value="panelState.panelConfig.cleanCanvas" />
        </div>
      </div>
    </section>

    <!-- 壁纸 -->
    <section class="sp-panel-section">
      <header class="sp-panel-head">
        <LineIcon name="image" :size="15" class="sp-panel-head-icon" />
        <h3 class="sp-panel-title">{{ $t('apps.baseSettings.wallpaper') }}</h3>
      </header>

      <NUpload
        action="/api/file/uploadImg"
        :show-file-list="false"
        name="imgfile"
        :headers="{ token: authStore.token as string }"
        :directory-dnd="true"
        @finish="handleUploadBackgroundFinish"
      >
        <NUploadDragger style="width: 100%;">
          <div
            class="wallpaper-preview"
            :style="{ background: `url(${panelState.panelConfig.backgroundImageSrc}) no-repeat center / cover` }"
          >
            <span class="wallpaper-preview-hint">{{ $t('apps.baseSettings.uploadOrDragText') }}</span>
          </div>
        </NUploadDragger>
      </NUpload>

      <div class="sp-row">
        <NButton size="small" :loading="bingLoading" @click="handleUseBingWallpaper">
          <template #icon>
            <LineIcon name="image-plus" :size="14" />
          </template>
          {{ $t('ange.settings.bingToday') }}
        </NButton>
        <NButton v-if="panelState.panelConfig.backgroundImageSrc" size="small" quaternary type="error" @click="panelState.panelConfig.backgroundImageSrc = ''">
          {{ $t('ange.settings.clearWallpaper') }}
        </NButton>
      </div>

      <div class="sp-row sp-row-toggle">
        <span class="sp-row-label">{{ $t('apps.baseSettings.customImageAddress') }}</span>
        <NSwitch v-model:value="showWallpaperInput" />
      </div>
      <NInput v-if="showWallpaperInput" v-model:value="panelState.panelConfig.backgroundImageSrc" size="small" clearable />

      <div class="sp-panel-grid sp-panel-grid-3">
        <div class="sp-field">
          <label class="sp-field-label">{{ $t('apps.baseSettings.vague') }}</label>
          <div class="sp-field-value">{{ panelState.panelConfig.backgroundBlur }}px</div>
          <NSlider v-model:value="panelState.panelConfig.backgroundBlur" :min="0" :max="40" :step="1" />
        </div>
        <div class="sp-field">
          <label class="sp-field-label">{{ $t('ange.settings.maskLight') }}</label>
          <div class="sp-field-value">{{ Math.round((panelState.panelConfig.backgroundMaskLight ?? 0.35) * 100) }}%</div>
          <NSlider v-model:value="panelState.panelConfig.backgroundMaskLight" :min="0" :max="1" :step="0.05" />
        </div>
        <div class="sp-field">
          <label class="sp-field-label">{{ $t('ange.settings.maskDark') }}</label>
          <div class="sp-field-value">{{ Math.round((panelState.panelConfig.backgroundMaskDark ?? 0.6) * 100) }}%</div>
          <NSlider v-model:value="panelState.panelConfig.backgroundMaskDark" :min="0" :max="1" :step="0.05" />
        </div>
      </div>

      <div class="sp-row sp-row-toggle">
        <span class="sp-row-label">Bing {{ $t('ange.settings.autoRotate') }}</span>
        <NSwitch v-model:value="panelState.panelConfig.bingAutoRotate" />
      </div>
      <div v-if="panelState.panelConfig.bingAutoRotate" class="sp-row">
        <span class="sp-row-label">{{ $t('ange.settings.rotateInterval') }}</span>
        <NInput
          :value="String(panelState.panelConfig.bingAutoRotateInterval || '')"
          size="small"
          :style="{ width: '110px' }"
          placeholder="60"
          @update:value="normalizeBingInterval"
        />
      </div>
    </section>

    <!-- 顶栏 -->
    <section class="sp-panel-section">
      <header class="sp-panel-head">
        <LineIcon name="panel-top" :size="15" class="sp-panel-head-icon" />
        <h3 class="sp-panel-title">{{ $t('ange.settings.topbar') }}</h3>
      </header>

      <div class="sp-panel-grid">
        <div class="sp-field sp-field-wide">
          <label class="sp-field-label">{{ $t('ange.settings.brandText') }}</label>
          <NInput v-model:value="panelState.panelConfig.logoText" size="small" show-count :maxlength="20" :placeholder="$t('ange.settings.brandTextPh')" />
        </div>
        <div class="sp-field">
          <label class="sp-field-label">{{ $t('ange.settings.brandShow') }}</label>
          <NSwitch v-model:value="panelState.panelConfig.brandShow" />
        </div>
        <div class="sp-field">
          <label class="sp-field-label">{{ $t('ange.settings.dateShow') }}</label>
          <NSwitch v-model:value="panelState.panelConfig.dateShow" />
        </div>
        <div class="sp-field">
          <label class="sp-field-label">{{ $t('apps.baseSettings.clockSecondShow') }}</label>
          <NSwitch v-model:value="panelState.panelConfig.clockShowSecond" />
        </div>
      </div>

      <div class="sp-panel-grid sp-panel-grid-3">
        <div class="sp-field">
          <label class="sp-field-label">{{ $t('ange.settings.searchBoxShow') }}</label>
          <NSwitch v-model:value="panelState.panelConfig.searchBoxShow" />
        </div>
        <div class="sp-field">
          <label class="sp-field-label">{{ $t('apps.baseSettings.searchBarSearchItem') }}</label>
          <NSwitch v-model:value="panelState.panelConfig.searchBoxSearchIcon" :disabled="!panelState.panelConfig.searchBoxShow" />
        </div>
        <div class="sp-field">
          <label class="sp-field-label">{{ $t('apps.baseSettings.netModeChangeButtonShow') }}</label>
          <NSwitch v-model:value="panelState.panelConfig.netModeChangeButtonShow" />
        </div>
      </div>

      <div class="sp-panel-grid sp-panel-grid-2">
        <div class="sp-field">
          <label class="sp-field-label">{{ $t('ange.settings.labelPrimary') }}</label>
          <NInput v-model:value="panelState.panelConfig.networkLabelPrimary" size="small" :maxlength="20" :placeholder="$t('ange.home.linkPrimary')" />
        </div>
        <div class="sp-field">
          <label class="sp-field-label">{{ $t('ange.settings.labelSecondary') }}</label>
          <NInput v-model:value="panelState.panelConfig.networkLabelSecondary" size="small" :maxlength="20" :placeholder="$t('ange.home.linkSecondary')" />
        </div>
      </div>

      <div class="sp-row">
        <NButton size="small" secondary @click="openManageSearchEngines">
          <template #icon>
            <LineIcon name="search" :size="14" />
          </template>
          {{ $t('ange.settings.manageEngines') }}
        </NButton>
      </div>
    </section>

    <!-- 内容 -->
    <section class="sp-panel-section">
      <header class="sp-panel-head">
        <LineIcon name="layout-dashboard" :size="15" class="sp-panel-head-icon" />
        <h3 class="sp-panel-title">{{ $t('apps.baseSettings.contentArea') }}</h3>
      </header>

      <div class="sp-panel-grid sp-panel-grid-2">
        <div class="sp-field">
          <label class="sp-field-label">{{ $t('common.style') }}</label>
          <NSelect v-model:value="panelState.panelConfig.iconStyle" :options="iconTypeOptions" size="small" />
        </div>
        <div class="sp-field">
          <label class="sp-field-label">{{ $t('common.textColor') }}</label>
          <NColorPicker v-model:value="panelState.panelConfig.iconTextColor" :show-alpha="false" size="small" :modes="['hex']" />
        </div>
      </div>

      <div class="sp-panel-grid sp-panel-grid-2">
        <div class="sp-field">
          <label class="sp-field-label">{{ $t('apps.baseSettings.hideTitle') }}</label>
          <NSwitch v-model:value="panelState.panelConfig.iconTextIconHideTitle" />
        </div>
        <div class="sp-field">
          <label class="sp-field-label">{{ $t('apps.baseSettings.hideDescription') }}</label>
          <NSwitch v-model:value="panelState.panelConfig.iconTextInfoHideDescription" />
        </div>
      </div>

      <div class="sp-panel-grid sp-panel-grid-2">
        <div class="sp-field">
          <label class="sp-field-label">{{ $t('apps.baseSettings.maxWidth') }} (px)</label>
          <NInput
            :value="String(panelState.panelConfig.maxWidth ?? '')"
            size="small"
            :maxlength="10"
            placeholder="1200"
            @update:value="(val: string) => panelState.panelConfig.maxWidth = Number(val) || 1200"
          />
        </div>
        <div class="sp-field">
          <label class="sp-field-label">{{ $t('common.style') }} · {{ $t('ange.settings.unit') }}</label>
          <NSelect v-model:value="panelState.panelConfig.maxWidthUnit" :options="maxWidthUnitOption" size="small" />
        </div>
      </div>

      <div class="sp-panel-grid sp-panel-grid-3">
        <div class="sp-field">
          <label class="sp-field-label">{{ $t('apps.baseSettings.topMargin') }} (px)</label>
          <NSlider v-model:value="panelState.panelConfig.marginTop" :min="0" :max="160" :step="5" />
        </div>
        <div class="sp-field">
          <label class="sp-field-label">{{ $t('apps.baseSettings.bottomMargin') }} (px)</label>
          <NSlider v-model:value="panelState.panelConfig.marginBottom" :min="0" :max="160" :step="5" />
        </div>
        <div class="sp-field">
          <label class="sp-field-label">{{ $t('apps.baseSettings.leftRightMargin') }} (px)</label>
          <NSlider v-model:value="panelState.panelConfig.marginX" :min="0" :max="160" :step="5" />
        </div>
      </div>

      <div class="sp-field sp-field-wide">
        <label class="sp-field-label">{{ $t('apps.baseSettings.customFooter') }}</label>
        <NInput v-model:value="panelState.panelConfig.footerHtml" type="textarea" :autosize="{ minRows: 2, maxRows: 5 }" />
      </div>
    </section>

    <!-- 系统状态 -->
    <section class="sp-panel-section">
      <header class="sp-panel-head">
        <LineIcon name="cpu" :size="15" class="sp-panel-head-icon" />
        <h3 class="sp-panel-title">{{ $t('apps.baseSettings.systemMonitorStatus') }}</h3>
      </header>

      <div class="sp-panel-grid sp-panel-grid-3">
        <div class="sp-field">
          <label class="sp-field-label">{{ $t('common.show') }}</label>
          <NSwitch v-model:value="panelState.panelConfig.systemMonitorShow" />
        </div>
        <div class="sp-field">
          <label class="sp-field-label">{{ $t('apps.baseSettings.showTitle') }}</label>
          <NSwitch v-model:value="panelState.panelConfig.systemMonitorShowTitle" />
        </div>
        <div class="sp-field">
          <label class="sp-field-label">{{ $t('apps.baseSettings.publicVisitModeShow') }}</label>
          <NSwitch v-model:value="panelState.panelConfig.systemMonitorPublicVisitModeShow" />
        </div>
      </div>
    </section>

    <div class="sp-panel-actions">
      <NPopconfirm @positive-click="resetPanelConfig">
        <template #trigger>
          <NButton size="small" quaternary type="error">
            {{ $t('common.reset') }}
          </NButton>
        </template>
        {{ $t('apps.baseSettings.resetWarnText') }}
      </NPopconfirm>
      <NButton size="small" type="primary" @click="uploadCloud">
        {{ $t('common.save') }}
      </NButton>
    </div>

    <!-- 搜索引擎管理 -->
    <NModal v-model:show="showManageSearchEngineModal" preset="card" style="width: min(520px, 94vw); border-radius: var(--sp-ui-radius-lg);" :title="$t('ange.settings.manageEngines')" :bordered="false">
      <div class="engine-list">
        <div
          v-for="(item, index) in searchBoxState.searchEngineList"
          :key="index"
          class="engine-row"
          :class="{ active: searchBoxState.currentSearchEngine?.title === item.title }"
        >
          <NAvatar :src="item.iconSrc || SvgSrcGoogle" :size="20" style="background-color: transparent;" round />
          <span class="engine-title">{{ item.title }}</span>
          <span v-if="searchBoxState.currentSearchEngine?.title === item.title" class="engine-badge">{{ $t('ange.settings.engineCurrent') }}</span>
          <span class="engine-actions">
            <NButton
              v-if="searchBoxState.currentSearchEngine?.title !== item.title"
              size="tiny"
              quaternary
              @click="handleSetDefaultEngine(item)"
            >
              {{ $t('ange.settings.engineSetDefault') }}
            </NButton>
            <NButton v-if="item.isCustom" size="tiny" quaternary @click="handleEditCustomEngine(index)">
              {{ $t('common.edit') }}
            </NButton>
            <NButton v-if="item.isCustom" size="tiny" quaternary type="error" @click="handleDeleteCustomEngine(Number(index))">
              {{ $t('common.delete') }}
            </NButton>
          </span>
        </div>
      </div>

      <div class="engine-form">
        <div class="sp-field">
          <label class="sp-field-label">{{ editingIndex !== -1 ? $t('ange.settings.engineEditTitle') : $t('ange.settings.engineAddTitle') }}</label>
          <NInput v-model:value="newEngine.title" size="small" :placeholder="$t('ange.settings.engineTitlePh')" />
        </div>
        <div class="sp-field">
          <label class="sp-field-label">{{ $t('ange.settings.engineUrl') }}</label>
          <NInput v-model:value="newEngine.url" size="small" placeholder="http://searxng.local/search?q=%s" />
        </div>
        <div class="sp-field">
          <label class="sp-field-label">{{ $t('ange.settings.engineIcon') }}</label>
          <NInput v-model:value="newEngine.iconSrc" size="small" placeholder="https://..." />
        </div>
        <div class="sp-modal-actions">
          <NButton v-if="editingIndex !== -1" size="small" quaternary @click="handleCancelEditEngine">
            {{ $t('common.cancel') }}
          </NButton>
          <NButton type="primary" size="small" @click="handleAddCustomEngine">
            {{ editingIndex !== -1 ? $t('common.save') : $t('ange.settings.engineAddSave') }}
          </NButton>
        </div>
      </div>
    </NModal>
  </div>
</template>

<style scoped>
.style-panel {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.sp-panel-section {
  border: 1px solid var(--sp-modal-muted-border);
  border-radius: var(--sp-ui-radius);
  background: var(--sp-modal-muted);
  padding: 13px 14px;
}

.sp-panel-head {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-bottom: 10px;
}

.sp-panel-head-icon {
  color: var(--sp-accent);
}

.sp-panel-title {
  margin: 0;
  color: var(--sp-ink);
  font-size: 13px;
  font-weight: 650;
  letter-spacing: -.01em;
}

.sp-panel-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px 18px;
}

.sp-panel-grid-2 {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.sp-panel-grid-3 {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.sp-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}

/* Keep toggle controls aligned with their labels instead of creating a second row. */
.sp-field:has(.n-switch) {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  column-gap: 10px;
  align-items: center;
}

.sp-field:has(.n-switch) .sp-field-label,
.sp-field:has(.n-switch) .sp-field-value {
  grid-column: 1;
}

.sp-field:has(.n-switch) .n-switch {
  grid-column: 2;
  grid-row: 1 / span 2;
  justify-self: end;
}

.sp-field-wide {
  grid-column: 1 / -1;
}

.sp-field-label {
  color: var(--sp-ink-secondary);
  font-size: 11.5px;
  font-weight: 600;
}

.sp-field-value {
  color: var(--sp-ink-muted);
  font-size: 11px;
}

.sp-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
  flex-wrap: wrap;
}

.sp-row-toggle {
  justify-content: space-between;
}

.sp-row-label {
  color: var(--sp-ink-secondary);
  font-size: 11.5px;
  font-weight: 550;
}

.wallpaper-preview {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 150px;
  width: 100%;
  border-radius: var(--sp-ui-radius-sm);
  background-color: var(--sp-modal-well);
}

.wallpaper-preview-hint {
  color: #FFFFFF;
  font-size: 12px;
  font-weight: 550;
  text-shadow: 0 1px 8px rgba(0, 0, 0, .6);
}

.sp-panel-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.engine-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 200px;
  overflow: auto;
  padding-right: 4px;
}

.engine-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 9px;
  border: 1px solid var(--sp-modal-muted-border);
  border-radius: var(--sp-ui-radius-xs);
  background: var(--sp-modal-muted);
}

.engine-row.active {
  border-color: var(--sp-accent);
  background: var(--sp-modal-card-active);
}

.engine-title {
  color: var(--sp-ink);
  font-size: 12.5px;
  font-weight: 550;
}

.engine-badge {
  color: var(--sp-accent);
  font-size: 10px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: var(--sp-ui-radius-pill);
  background: var(--sp-accent-tint);
}

.engine-actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 2px;
}

.engine-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px solid var(--sp-modal-muted-border);
}

.sp-modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

@media (max-width: 700px) {
  .sp-panel-grid,
  .sp-panel-grid-2,
  .sp-panel-grid-3 {
    grid-template-columns: 1fr;
  }
}
</style>
