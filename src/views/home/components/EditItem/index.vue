<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { NButton, NInput, NModal, NSelect, useMessage } from 'naive-ui'
import IconEditor from './IconEditor.vue'
import { saveBookmark, updateBookmark } from '@/api/bookmarks'
import { edit, getSiteFavicon } from '@/api/panel/itemIcon'
import { fetchBookmarkMetadata, listBookmarkFolders, listBookmarks } from '@/api/bookmarks'
import { getList as getGroupList } from '@/api/panel/itemIconGroup'
import { getListByGroupId as getGroupItems } from '@/api/panel/itemIcon'
import { LineIcon } from '@/components/common'
import { t } from '@/locales'

interface Props {
  visible: boolean
  itemInfo: Panel.Info | null
  itemGroupId?: number
  mode?: 'website' | 'webpage'
}

const props = defineProps<Props>()
const emit = defineEmits<Emit>()
const ms = useMessage()
const submitLoading = ref(false)
const getIconLoading = ref([false, false])
const metadataLoading = ref(false)
const itemIconGroupOptions = ref<{ label: string, value: number }[]>([])
const activeTab = ref<'link' | 'icon' | 'note'>('link')
const dupeWarning = ref('')
const noteLength = computed(() => (model.value.note ?? '').length)

const restoreDefault: Panel.ItemInfo = {
  icon: null,
  title: '',
  url: '',
  lanUrl: '',
  description: '',
  note: '',
  extraLinks: [],
  pinned: false,
  openMethod: 2,
}

interface Emit {
  (e: 'update:visible', visible: boolean): void
  (e: 'done', item: Panel.Info): void
}

const model = ref<Panel.ItemInfo>(props.itemInfo ? { ...props.itemInfo } : { ...restoreDefault })

const show = computed({
  get: () => props.visible,
  set: (visible: boolean) => {
    emit('update:visible', visible)
  },
})

const isEditing = computed(() => Boolean(props.itemInfo?.id))

const openMethodOptions = [
  { label: t('iconItem.currentPageOpen'), value: 1 },
  { label: t('iconItem.newWindowOpen'), value: 2 },
  { label: t('iconItem.currentPageLayerOpen'), value: 3 },
]

const tabs = computed(() => [
  { key: 'link', label: t('ange.editor.tabLink'), icon: 'link' },
  { key: 'icon', label: t('ange.editor.tabIcon'), icon: 'image' },
  { key: 'note', label: t('ange.editor.tabNote'), icon: 'sticky-note' },
])

function addExtraLink() {
  if (!model.value.extraLinks)
    model.value.extraLinks = []
  if (model.value.extraLinks.length >= 20) {
    ms.warning(t('ange.editor.extraLinksMax'))
    return
  }
  model.value.extraLinks.push({ title: '', url: '' })
}

function removeExtraLink(index: number) {
  model.value.extraLinks?.splice(index, 1)
}

function isSafeUrl(value: string) {
  const trimmed = value.trim()
  if (!trimmed)
    return true
  if (/^https?:\/\//i.test(trimmed))
    return true
  if (trimmed.startsWith('/') && !trimmed.startsWith('//'))
    return true
  return false
}

function validate(): string {
  const title = model.value.title?.trim()
  if (!title) {
    activeTab.value = 'link'
    return t('ange.editor.titleRequired')
  }
  if (title.length > 50) {
    activeTab.value = 'link'
    return t('ange.editor.titleTooLong')
  }
  if (!model.value.url?.trim()) {
    activeTab.value = 'link'
    return t('ange.editor.urlRequired')
  }
  if (model.value.url.trim().length > 1000 || !isSafeUrl(model.value.url)) {
    activeTab.value = 'link'
    return t('ange.editor.urlInvalid')
  }
  if (model.value.lanUrl && (model.value.lanUrl.trim().length > 1000 || !isSafeUrl(model.value.lanUrl))) {
    activeTab.value = 'link'
    return t('ange.editor.urlInvalid')
  }
  for (const [index, link] of (model.value.extraLinks ?? []).entries()) {
    if (link.url && !isSafeUrl(link.url)) {
      activeTab.value = 'link'
      return t('ange.editor.extraLinkInvalid', { index: index + 1 })
    }
    if ((link.title ?? '').length > 60)
      return t('ange.editor.extraLinkTitleTooLong', { index: index + 1 })
  }
  if ((model.value.note ?? '').length > 4000)
    return t('ange.editor.noteTooLong')
  return ''
}

async function checkDupe() {
  dupeWarning.value = ''
  const groupId = model.value.itemIconGroupId
  const url = model.value.url?.trim()
  if (!groupId || !url)
    return
  try {
    if (props.mode === 'webpage') {
      const res = await listBookmarks<Common.ListResponse<Bookmark.Info[]>>({ folderId: groupId })
      if (res.code === 0) {
        const list = Array.isArray(res.data) ? res.data : (res.data.list ?? [])
        const dupe = list.find(item => String(item.id) !== String(model.value.bookmarkId ?? model.value.id) && item.url === url)
        if (dupe)
          dupeWarning.value = t('ange.editor.dupeWarn', { title: dupe.title })
      }
      return
    }
    const res = await getGroupItems<Common.ListResponse<Panel.ItemInfo[]>>(groupId)
    if (res.code === 0) {
      const dupe = res.data.list.find((item: Panel.ItemInfo) => item.id !== model.value.id && (item.url === url || item.lanUrl === url))
      if (dupe)
        dupeWarning.value = t('ange.editor.dupeWarn', { title: dupe.title })
    }
  }
  catch { /* dupe check is best-effort */ }
}

async function editApi() {
  submitLoading.value = true
  try {
    const payload: Panel.ItemInfo = {
      ...model.value,
      title: model.value.title.trim(),
      url: model.value.url.trim(),
      lanUrl: (model.value.lanUrl ?? '').trim(),
      note: model.value.note ?? '',
      extraLinks: (model.value.extraLinks ?? [])
        .filter(link => link.url.trim())
        .map(link => ({ title: (link.title ?? '').trim(), url: link.url.trim() })),
    }
    if (props.mode === 'webpage') {
      const bookmark: Bookmark.Info = {
        id: payload.id,
        title: payload.title,
        url: payload.url,
        note: payload.note,
        tags: payload.tags ?? [],
        favorite: payload.favorite ?? payload.pinned ?? false,
        archived: payload.archived ?? false,
        read: payload.read ?? false,
        folderId: payload.itemIconGroupId,
        cover: payload.cover ?? payload.icon?.src ?? null,
      }
      const response = payload.id != null
        ? await updateBookmark(payload.id, bookmark)
        : await saveBookmark(bookmark)
      if (response.code === 0) {
        show.value = false
        model.value = { ...restoreDefault }
        emit('done', payload)
      }
      else { ms.error(`${t('common.saveFail')}:${response.msg}`) }
      submitLoading.value = false
      return
    }
    const { code, data, msg } = await edit<Panel.ItemInfo>(payload)
    if (code === 0) {
      show.value = false
      model.value = { ...restoreDefault }
      emit('done', data)
    }
    else {
      ms.error(`${t('common.saveFail')}:${msg}`)
    }
  }
  catch {
    ms.error(t('common.saveFail'))
  }
  submitLoading.value = false
}

function handleSave() {
  const error = validate()
  if (error) {
    ms.warning(error)
    return
  }
  editApi()
}

async function getIconByUrl(url: string, loadingIndex: number) {
  if (!url.trim())
    return
  getIconLoading.value[loadingIndex] = true
  try {
    const { code, data } = await getSiteFavicon<{ iconUrl: string }>(url)
    if (code === 0) {
      model.value.icon = {
        itemType: 2,
        src: data.iconUrl,
      }
    }
    else {
      ms.error(t('iconItem.geticonFail'))
    }
  }
  catch {
    ms.error(t('iconItem.geticonFail'))
  }
  getIconLoading.value[loadingIndex] = false
}

async function fetchMetadata() {
  const url = model.value.url?.trim()
  if (!url)
    return
  metadataLoading.value = true
  try {
    const res = await fetchBookmarkMetadata<{ title: string, description: string, favicon: string }>(url)
    if (res.code === 0 && res.data) {
      if (!model.value.title?.trim() || model.value.title === url)
        model.value.title = res.data.title || model.value.title
      if (!model.value.description?.trim())
        model.value.description = res.data.description || ''
      if (res.data.favicon)
        model.value.icon = { itemType: 2, src: res.data.favicon }
      ms.success('网页信息已获取')
    }
    else {
      ms.error(res.msg || '获取网页信息失败')
    }
  }
  catch {
    ms.error('获取网页信息失败')
  }
  finally {
    metadataLoading.value = false
  }
}

async function getGroupListOptions() {
  try {
    if (props.mode === 'webpage') {
      const { data, code } = await listBookmarkFolders<Common.ListResponse<Bookmark.Folder[]>>()
      if (code === 0) {
        itemIconGroupOptions.value = data.list.map(folder => ({ value: Number(folder.id), label: folder.title || folder.name || String(folder.id) }))
        if (!model.value.itemIconGroupId && data.list.length)
          model.value.itemIconGroupId = Number(data.list[0].id)
      }
      return
    }
    const { data, code } = await getGroupList<Common.ListResponse<Panel.ItemIconGroup[]>>()
    if (code === 0) {
      itemIconGroupOptions.value = data.list.map(element => ({
        value: element.id as number,
        label: `${element.title}${element.groupType === 'webpage' ? ` · ${t('ange.settings.groupBookmark')}` : ''}`,
      }))
      if (!model.value.itemIconGroupId && data.list.length)
        model.value.itemIconGroupId = data.list[0].id
    }
  }
  catch { ms.error(t('iconItem.getGroupFail')) }
}

watch(() => props.visible, (newValue) => {
  if (newValue === true) {
    model.value = props.itemInfo ? { ...props.itemInfo } : { ...restoreDefault }
    if (!model.value.extraLinks)
      model.value.extraLinks = []
    if (!model.value.note)
      model.value.note = ''
    if (props.itemGroupId)
      model.value.itemIconGroupId = props.itemGroupId
    activeTab.value = 'link'
    dupeWarning.value = ''
    getGroupListOptions()
  }
})

watch(() => model.value.url, () => {
  checkDupe()
})

watch(() => model.value.itemIconGroupId, () => {
  checkDupe()
})
</script>

<template>
  <NModal
    v-model:show="show"
    preset="card"
    style="width: min(720px, 94vw); border-radius: var(--sp-ui-radius-lg);"
    :bordered="false"
    role="dialog"
    aria-modal="true"
    @after-leave="activeTab = 'link'"
  >
    <template #header>
      <div class="ed-head">
        <LineIcon :name="isEditing ? 'square-pen' : 'plus'" :size="15" class="ed-head-icon" />
        <span>{{ isEditing ? $t('iconItem.edit') : $t('iconItem.add') }}</span>
      </div>
    </template>
    <template #header-extra>
      <button type="button" class="ed-close" :aria-label="$t('ange.common.close')" @click="show = false">
        <LineIcon name="x" :size="16" />
      </button>
    </template>

    <div class="ed-body">
      <!-- tabs -->
      <div class="ed-tabs" role="tablist">
        <button
          v-for="tab in tabs"
          :key="tab.key"
          type="button"
          class="ed-tab"
          :class="{ active: activeTab === tab.key }"
          role="tab"
          :aria-selected="activeTab === tab.key"
          @click="activeTab = tab.key as any"
        >
          <LineIcon :name="tab.icon" :size="14" />
          <span>{{ tab.label }}</span>
        </button>
      </div>

      <!-- group select -->
      <div class="ed-row">
        <label class="ed-label">{{ $t('iconItem.iconGroup') }}</label>
        <NSelect v-model:value="model.itemIconGroupId" :options="itemIconGroupOptions" size="small" />
      </div>

      <!-- 链接 tab -->
      <div v-show="activeTab === 'link'" class="ed-pane">
        <div class="ed-grid">
          <div class="ed-field">
            <label class="ed-label">{{ $t('common.title') }} <span class="ed-req">*</span></label>
            <NInput v-model:value="model.title" size="small" :maxlength="50" show-count :placeholder="$t('form.required')" />
          </div>
          <div class="ed-field">
            <label class="ed-label">{{ $t('iconItem.openMethod') }}</label>
            <NSelect v-model:value="model.openMethod" :options="openMethodOptions" size="small" />
          </div>
        </div>

        <div class="ed-field">
          <label class="ed-label">{{ $t('iconItem.url') }} <span class="ed-req">*</span></label>
          <div class="ed-url-row">
            <NInput v-model:value="model.url" size="small" :maxlength="1000" placeholder="http(s):// 或 /path" />
            <NButton size="small" :disabled="!model.url" :loading="metadataLoading" @click="fetchMetadata">
              获取信息
            </NButton>
            <NButton size="small" :disabled="!model.url" :loading="getIconLoading[0]" @click="getIconByUrl(model.url, 0)">
              {{ $t('iconItem.getIcon') }}
            </NButton>
          </div>
        </div>

        <div class="ed-field">
          <label class="ed-label">{{ $t('iconItem.lanUrl') }}</label>
          <div class="ed-url-row">
            <NInput v-model:value="model.lanUrl" size="small" :maxlength="1000" :placeholder="$t('iconItem.lanUrlInputPlaceholder')" />
            <NButton size="small" :disabled="!model.lanUrl" :loading="getIconLoading[1]" @click="getIconByUrl(model.lanUrl || '', 1)">
              {{ $t('iconItem.getIcon') }}
            </NButton>
          </div>
        </div>

        <div v-if="dupeWarning" class="ed-dupe">
          <LineIcon name="circle-alert" :size="14" />
          <span>{{ dupeWarning }}</span>
        </div>

        <div class="ed-field">
          <label class="ed-label">{{ $t('common.description') }}</label>
          <NInput v-model:value="model.description" size="small" :maxlength="200" />
        </div>

        <div class="ed-field">
          <div class="ed-label-row">
            <label class="ed-label">{{ $t('ange.editor.extraLinks') }}</label>
            <button type="button" class="ed-add-link" @click="addExtraLink">
              <LineIcon name="plus" :size="13" />
              {{ $t('common.add') }}
            </button>
          </div>
          <div v-if="(model.extraLinks ?? []).length === 0" class="ed-extra-empty">
            {{ $t('ange.editor.extraLinksEmpty') }}
          </div>
          <div v-for="(link, index) in model.extraLinks" :key="index" class="ed-extra-row">
            <NInput v-model:value="link.title" size="small" :maxlength="60" :placeholder="$t('ange.editor.extraLinkTitle')" class="ed-extra-title" />
            <NInput v-model:value="link.url" size="small" :maxlength="1000" placeholder="http(s):// 或 /path" class="ed-extra-url" />
            <button type="button" class="ed-extra-remove" :title="$t('common.delete')" :aria-label="$t('common.delete')" @click="removeExtraLink(index)">
              <LineIcon name="x" :size="14" />
            </button>
          </div>
          <p class="ed-hint">{{ $t('ange.editor.extraLinksHint') }}</p>
        </div>
      </div>

      <!-- 图标 tab -->
      <div v-show="activeTab === 'icon'" class="ed-pane">
        <IconEditor v-model:item-icon="model.icon" />
      </div>

      <!-- 备注 tab -->
      <div v-show="activeTab === 'note'" class="ed-pane">
        <div class="ed-field">
          <div class="ed-label-row">
            <label class="ed-label">{{ $t('ange.editor.note') }}</label>
            <span class="ed-note-count">{{ noteLength }} / 4000</span>
          </div>
          <NInput v-model:value="model.note" type="textarea" :maxlength="4000" :autosize="{ minRows: 6, maxRows: 12 }" :placeholder="$t('ange.editor.notePlaceholder')" />
          <p class="ed-hint">{{ $t('ange.editor.noteHint') }}</p>
        </div>
        <div class="ed-field">
          <label class="ed-label">{{ $t('ange.editor.pinned') }}</label>
          <button type="button" class="ed-pin" :class="{ active: model.pinned }" @click="model.pinned = !model.pinned">
            <LineIcon :name="model.pinned ? 'pin' : 'pin-off'" :size="14" />
            <span>{{ model.pinned ? $t('ange.editor.pinnedOn') : $t('ange.editor.pinnedOff') }}</span>
          </button>
        </div>
      </div>
    </div>

    <template #action>
      <div class="ed-actions">
        <NButton size="small" quaternary @click="show = false">
          {{ $t('common.cancel') }}
        </NButton>
        <NButton size="small" type="primary" :loading="submitLoading" @click="handleSave">
          {{ $t('common.save') }}
        </NButton>
      </div>
    </template>
  </NModal>
</template>

<style scoped>
.ed-head {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 13.5px;
  font-weight: 650;
}

.ed-head-icon {
  color: var(--sp-accent);
}

.ed-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: 0;
  border-radius: 9px;
  background: var(--sp-control-subtle);
  color: var(--sp-ink-secondary);
  cursor: pointer;
}

.ed-body {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 12px;
}

.ed-tabs {
  display: inline-flex;
  gap: 3px;
  padding: 3px;
  border-radius: var(--sp-ui-radius-sm);
  background: var(--sp-modal-muted);
  border: 1px solid var(--sp-modal-muted-border);
  align-self: flex-start;
}

.ed-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 12px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--sp-ink-secondary);
  font-family: inherit;
  font-size: 12px;
  font-weight: 550;
  cursor: pointer;
  transition: background-color var(--sp-dur-fast) var(--sp-ease), color var(--sp-dur-fast) var(--sp-ease);
}

.ed-tab:hover {
  color: var(--sp-ink);
  background: var(--sp-modal-nav-hover);
}

.ed-tab.active {
  background: var(--sp-modal-nav-active);
  color: var(--sp-ink);
  font-weight: 600;
  box-shadow: var(--sp-shadow-sm);
}

.ed-pane {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.ed-row {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.ed-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.ed-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}

.ed-label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.ed-label {
  color: var(--sp-ink-secondary);
  font-size: 11.5px;
  font-weight: 600;
}

.ed-req {
  color: var(--sp-crimson);
}

.ed-url-row {
  display: flex;
  gap: 6px;
  align-items: center;
}

.ed-url-row > :first-child {
  flex: 1;
  min-width: 0;
}

.ed-dupe {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 7px 10px;
  border-radius: var(--sp-ui-radius-xs);
  background: color-mix(in srgb, var(--sp-amber) 10%, transparent);
  color: var(--sp-amber);
  font-size: 11.5px;
  line-height: 1.5;
}

.ed-extra-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.ed-extra-title {
  width: 180px;
  flex-shrink: 0;
}

.ed-extra-url {
  flex: 1;
  min-width: 0;
}

.ed-extra-remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  flex-shrink: 0;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--sp-ink-muted);
  cursor: pointer;
  transition: background-color var(--sp-dur-fast) var(--sp-ease), color var(--sp-dur-fast) var(--sp-ease);
}

.ed-extra-remove:hover {
  background: var(--sp-modal-nav-hover);
  color: var(--sp-crimson);
}

.ed-add-link {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 9px;
  border: 1px dashed var(--sp-modal-muted-border);
  border-radius: 7px;
  background: transparent;
  color: var(--sp-ink-secondary);
  font-family: inherit;
  font-size: 11px;
  font-weight: 550;
  cursor: pointer;
  transition: border-color var(--sp-dur-fast) var(--sp-ease), color var(--sp-dur-fast) var(--sp-ease);
}

.ed-add-link:hover {
  border-color: var(--sp-accent);
  color: var(--sp-accent);
}

.ed-extra-empty {
  padding: 10px;
  border: 1px dashed var(--sp-modal-muted-border);
  border-radius: var(--sp-ui-radius-xs);
  color: var(--sp-ink-muted);
  font-size: 11.5px;
  text-align: center;
}

.ed-hint {
  margin: 0;
  color: var(--sp-ink-muted);
  font-size: 10.5px;
  line-height: 1.5;
}

.ed-note-count {
  color: var(--sp-ink-muted);
  font-family: var(--sp-font-mono);
  font-size: 10.5px;
}

.ed-pin {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  align-self: flex-start;
  height: 32px;
  padding: 0 12px;
  border: 1px solid var(--sp-modal-muted-border);
  border-radius: var(--sp-ui-radius-xs);
  background: var(--sp-modal-muted);
  color: var(--sp-ink-secondary);
  font-family: inherit;
  font-size: 12px;
  font-weight: 550;
  cursor: pointer;
  transition: border-color var(--sp-dur-fast) var(--sp-ease), background-color var(--sp-dur-fast) var(--sp-ease), color var(--sp-dur-fast) var(--sp-ease);
}

.ed-pin:hover {
  border-color: var(--sp-hover-border);
}

.ed-pin.active {
  border-color: var(--sp-accent);
  background: var(--sp-accent-tint);
  color: var(--sp-accent);
}

.ed-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

@media (max-width: 620px) {
  .ed-grid {
    grid-template-columns: 1fr;
  }

  .ed-tabs {
    max-width: 100%;
    overflow-x: auto;
  }

  .ed-extra-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto;
  }

  .ed-extra-title {
    width: auto;
  }
}

@media (max-width: 460px) {
  .ed-url-row {
    flex-wrap: wrap;
  }

  .ed-url-row > :first-child {
    flex-basis: 100%;
  }

  .ed-url-row > :last-child {
    margin-left: auto;
  }

  .ed-extra-row {
    grid-template-columns: minmax(0, 1fr) auto;
  }

  .ed-extra-title,
  .ed-extra-url {
    grid-column: 1;
  }

  .ed-extra-title {
    grid-row: 1;
  }

  .ed-extra-url {
    grid-row: 2;
  }

  .ed-extra-remove {
    grid-column: 2;
    grid-row: 1 / span 2;
  }
}
</style>
