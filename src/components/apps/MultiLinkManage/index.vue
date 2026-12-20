<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { NInput, useMessage } from 'naive-ui'
import { getList as getGroupList } from '@/api/panel/itemIconGroup'
import { getListByGroupId as getGroupItems } from '@/api/panel/itemIcon'
import { set as setUserConfig } from '@/api/panel/userConfig'
import { LineIcon } from '@/components/common'
import { usePanelState } from '@/store'
import { t } from '@/locales'

const ms = useMessage()
const panelState = usePanelState()

interface GroupRow extends Panel.ItemIconGroup {
  items: Panel.ItemInfo[]
  loaded: boolean
}

const groups = ref<GroupRow[]>([])
const loading = ref(false)
const saving = ref(false)

const labelPrimary = ref(panelState.panelConfig.networkLabelPrimary ?? '默认链接')
const labelSecondary = ref(panelState.panelConfig.networkLabelSecondary ?? '内网链接')

const stats = computed(() => {
  let websiteItems = 0
  let webpageItems = 0
  let extraLinks = 0
  for (const group of groups.value) {
    const count = group.items.length
    if (group.groupType === 'webpage')
      webpageItems += count
    else
      websiteItems += count
    for (const item of group.items)
      extraLinks += item.extraLinks?.length ?? 0
  }
  return { websiteItems, webpageItems, extraLinks }
})

function load() {
  loading.value = true
  getGroupList<Common.ListResponse<Panel.ItemIconGroup[]>>().then(({ code, data }) => {
    if (code === 0) {
      groups.value = data.list.map(group => ({ ...group, items: [], loaded: false }))
      for (const group of groups.value) {
        if (group.id)
          loadItems(group)
      }
    }
    loading.value = false
  }).catch(() => {
    loading.value = false
  })
}

function loadItems(group: GroupRow) {
  if (!group.id)
    return
  getGroupItems<Common.ListResponse<Panel.ItemInfo[]>>(group.id).then(({ code, data }: { code: number, data: { list: Panel.ItemInfo[] } }) => {
    if (code === 0) {
      group.items = data.list
      group.loaded = true
    }
  })
}

async function saveLabels() {
  if (saving.value)
    return
  saving.value = true
  const primary = labelPrimary.value.trim() || '默认链接'
  const secondary = labelSecondary.value.trim() || '内网链接'
  panelState.panelConfig.networkLabelPrimary = primary
  panelState.panelConfig.networkLabelSecondary = secondary
  try {
    const res = await setUserConfig({ panel: panelState.panelConfig })
    if (res.code === 0) {
      panelState.recordState()
      ms.success(t('common.saveSuccess'))
    }
    else {
      ms.error(t('common.saveFail') + res.msg)
    }
  }
  catch {
    ms.error(t('common.networkError'))
  }
  finally {
    saving.value = false
  }
}

function groupLinkCount(group: GroupRow) {
  let count = 0
  for (const item of group.items) {
    if (item.url)
      count++
    if (item.lanUrl)
      count++
    count += item.extraLinks?.length ?? 0
  }
  return count
}

onMounted(() => {
  load()
})
</script>

<template>
  <div class="ml-panel">
    <section class="ml-section">
      <header class="ml-head">
        <LineIcon name="arrow-left-right" :size="15" class="ml-head-icon" />
        <h3 class="ml-title">{{ $t('ange.settings.networkLabels') }}</h3>
      </header>
      <p class="ml-desc">{{ $t('ange.settings.networkLabelsDesc') }}</p>

      <div class="ml-labels">
        <div class="ml-field">
          <label class="ml-label">{{ $t('ange.settings.labelPrimary') }}</label>
          <NInput v-model:value="labelPrimary" size="small" :maxlength="20" :placeholder="$t('ange.home.linkPrimary')" />
        </div>
        <div class="ml-field">
          <label class="ml-label">{{ $t('ange.settings.labelSecondary') }}</label>
          <NInput v-model:value="labelSecondary" size="small" :placeholder="$t('ange.home.linkSecondary')" :maxlength="20" />
        </div>
        <div class="ml-field ml-field-btn">
          <button type="button" class="ml-save" :disabled="saving" @click="saveLabels">
            <LineIcon name="save" :size="14" />
            {{ $t('common.save') }}
          </button>
        </div>
      </div>

      <div class="ml-explain">
        <div class="ml-explain-row">
          <span class="ml-explain-badge">{{ labelPrimary }}</span>
          <span>{{ $t('ange.settings.explainPrimary') }}</span>
        </div>
        <div class="ml-explain-row">
          <span class="ml-explain-badge is-secondary">{{ labelSecondary }}</span>
          <span>{{ $t('ange.settings.explainSecondary') }}</span>
        </div>
        <div class="ml-explain-row">
          <span class="ml-explain-badge is-extra">{{ $t('ange.home.linkExtraTitle') }}</span>
          <span>{{ $t('ange.settings.explainExtra') }}</span>
        </div>
      </div>
    </section>

    <section class="ml-section">
      <header class="ml-head">
        <LineIcon name="layers" :size="15" class="ml-head-icon" />
        <h3 class="ml-title">{{ $t('ange.settings.linkStats') }}</h3>
      </header>

      <div class="ml-stats">
        <div class="ml-stat">
          <span class="ml-stat-value">{{ stats.websiteItems }}</span>
          <span class="ml-stat-label">{{ $t('ange.settings.statWebsiteItems') }}</span>
        </div>
        <div class="ml-stat">
          <span class="ml-stat-value">{{ stats.webpageItems }}</span>
          <span class="ml-stat-label">{{ $t('ange.settings.statBookmarks') }}</span>
        </div>
        <div class="ml-stat">
          <span class="ml-stat-value">{{ stats.extraLinks }}</span>
          <span class="ml-stat-label">{{ $t('ange.settings.statExtraLinks') }}</span>
        </div>
      </div>

      <div class="ml-groups">
        <div v-for="group in groups" :key="group.id" class="ml-group-row">
          <span class="ml-group-icon">
            <LineIcon :name="group.groupType === 'webpage' ? 'bookmark' : 'layout-grid'" :size="14" />
          </span>
          <span class="ml-group-title">{{ group.title }}</span>
          <span class="ml-group-meta">
            {{ group.items.length }} {{ $t('ange.settings.unitItems') }} · {{ groupLinkCount(group) }} {{ $t('ange.settings.unitLinks') }}
          </span>
        </div>
        <div v-if="groups.length === 0 && !loading" class="ml-empty">
          {{ $t('ange.common.empty') }}
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.ml-panel {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.ml-section {
  border: 1px solid var(--sp-modal-muted-border);
  border-radius: var(--sp-ui-radius);
  background: var(--sp-modal-muted);
  padding: 13px 14px;
}

.ml-head {
  display: flex;
  align-items: center;
  gap: 7px;
}

.ml-head-icon {
  color: var(--sp-accent);
}

.ml-title {
  margin: 0;
  color: var(--sp-ink);
  font-size: 13px;
  font-weight: 650;
}

.ml-desc {
  margin: 5px 0 0;
  color: var(--sp-ink-muted);
  font-size: 11.5px;
  line-height: 1.6;
}

.ml-labels {
  display: grid;
  grid-template-columns: 1fr 1fr auto;
  gap: 12px;
  align-items: end;
  margin-top: 12px;
}

.ml-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}

.ml-label {
  color: var(--sp-ink-secondary);
  font-size: 11.5px;
  font-weight: 600;
}

.ml-save {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 13px;
  border: 0;
  border-radius: var(--sp-ui-radius-xs);
  background: var(--sp-accent);
  color: var(--sp-on-accent);
  font-family: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color var(--sp-dur-fast) var(--sp-ease), opacity var(--sp-dur-fast) var(--sp-ease);
}

.ml-save:hover:not(:disabled) {
  background: var(--sp-accent-hover);
}

.ml-save:disabled {
  opacity: .65;
  cursor: not-allowed;
}

.ml-explain {
  display: flex;
  flex-direction: column;
  gap: 7px;
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--sp-modal-muted-border);
}

.ml-explain-row {
  display: flex;
  align-items: baseline;
  gap: 9px;
  color: var(--sp-ink-secondary);
  font-size: 11.5px;
  line-height: 1.55;
}

.ml-explain-badge {
  flex-shrink: 0;
  padding: 1px 8px;
  border-radius: var(--sp-ui-radius-pill);
  background: var(--sp-accent-tint);
  color: var(--sp-accent);
  font-size: 10.5px;
  font-weight: 600;
}

.ml-explain-badge.is-secondary {
  background: color-mix(in srgb, var(--sp-amber) 14%, transparent);
  color: var(--sp-amber);
}

.ml-explain-badge.is-extra {
  background: var(--sp-modal-nav-hover);
  color: var(--sp-ink-secondary);
}

.ml-stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  margin-top: 12px;
}

.ml-stat {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 12px 8px;
  border: 1px solid var(--sp-modal-muted-border);
  border-radius: var(--sp-ui-radius-sm);
  background: var(--sp-modal-card);
}

.ml-stat-value {
  color: var(--sp-ink);
  font-family: var(--sp-font-mono);
  font-size: 20px;
  font-weight: 650;
}

.ml-stat-label {
  color: var(--sp-ink-muted);
  font-size: 10.5px;
}

.ml-groups {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin-top: 12px;
}

.ml-group-row {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 7px 10px;
  border-radius: var(--sp-ui-radius-xs);
  background: var(--sp-modal-card);
  border: 1px solid var(--sp-modal-muted-border);
}

.ml-group-icon {
  display: inline-flex;
  color: var(--sp-ink-secondary);
}

.ml-group-title {
  color: var(--sp-ink);
  font-size: 12.5px;
  font-weight: 550;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ml-group-meta {
  margin-left: auto;
  flex-shrink: 0;
  color: var(--sp-ink-muted);
  font-size: 11px;
}

.ml-empty {
  padding: 20px 0;
  color: var(--sp-ink-muted);
  font-size: 12px;
  text-align: center;
}

@media (max-width: 620px) {
  .ml-labels {
    grid-template-columns: 1fr;
  }
}
</style>
