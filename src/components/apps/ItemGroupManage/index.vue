<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { NButton, NForm, NFormItem, NInput, NModal, NRadio, NRadioGroup, useDialog, useMessage } from 'naive-ui'
import { VueDraggable } from 'vue-draggable-plus'
import { deletes, edit, getList, saveSort } from '@/api/panel/itemIconGroup'
import { getListByGroupId as getGroupItems } from '@/api/panel/itemIcon'
import { createBookmarkFolder, deleteBookmarkFolder, listBookmarkFolders, updateBookmarkFolder } from '@/api/bookmarks'
import { listBookmarks } from '@/api/bookmarks'
import { LineIcon } from '@/components/common'
import { t } from '@/locales'

const ms = useMessage()
const dialog = useDialog()
const sortStatus = ref(false)
const groups = ref<Panel.ItemIconGroup[]>([])
const counts = ref<Record<number, number>>({})

const editModalShow = ref(false)
const editStatus = ref<1 | 2>(1)
const model = ref<Panel.ItemIconGroup>(defaultModel())

function defaultModel(): Panel.ItemIconGroup {
  return {
    title: '',
    icon: '',
    description: '',
    groupType: 'website',
    sort: 9999,
  }
}

function openAdd() {
  editStatus.value = 1
  model.value = defaultModel()
  editModalShow.value = true
}

function openEdit(groupInfo: Panel.ItemIconGroup) {
  editStatus.value = 2
  model.value = { ...groupInfo }
  editModalShow.value = true
}

function handleDragSort() {
  sortStatus.value = true
}

async function handleSaveSort() {
  const websiteItems: Common.SortItemRequest[] = []
  const updates: Promise<any>[] = []
  for (let i = 0; i < groups.value.length; i++) {
    const group = groups.value[i]
    if (!group.id)
      continue
    if (group.groupType === 'webpage')
      updates.push(updateBookmarkFolder(group.id, { sort: i + 1 }))
    else
      websiteItems.push({ id: group.id as number, sort: i + 1 })
  }
  try {
    if (websiteItems.length)
      updates.push(saveSort(websiteItems))
    const results = await Promise.all(updates)
    if (results.every(result => result.code === 0)) {
      ms.success(t('common.saveSuccess'))
      sortStatus.value = false
    }
    else { ms.error(t('common.saveFail')) }
  }
  catch { ms.error(t('common.networkError')) }
}

function handleDelete(groupInfo: Panel.ItemIconGroup) {
  dialog.warning({
    title: t('common.warning'),
    content: t('apps.itemGroupManage.deleteWarnText', { name: groupInfo.title }),
    positiveText: t('common.confirm'),
    negativeText: t('common.cancel'),
    onPositiveClick: () => {
      if (groupInfo.id) {
        const request = groupInfo.groupType === 'webpage'
          ? deleteBookmarkFolder(groupInfo.id)
          : deletes([groupInfo.id])
        request.then(({ code, msg }) => {
          if (code !== 0)
            ms.error(`${t('common.deleteFail')}:${msg}`)
          else
            refreshList()
        })
      }
    },
  })
}

async function handleSaveGroup() {
  const title = model.value.title?.trim()
  if (!title) {
    ms.error(t('form.required'))
    return
  }
  // editing an existing group: keep stored groupType when untouched
  const payload: Panel.ItemIconGroup = {
    ...model.value,
    title,
    groupType: model.value.groupType ?? 'website',
  }
  try {
    const response = payload.groupType === 'webpage'
      ? payload.id
        ? await updateBookmarkFolder(payload.id, { name: title, description: payload.description ?? '', sort: payload.sort })
        : await createBookmarkFolder({ name: title, description: payload.description ?? '', sort: payload.sort })
      : await edit(payload)
    const { code, msg } = response
    if (code !== 0) {
      ms.error(msg || t('common.saveFail'))
      return
    }
    ms.success(t('common.saveSuccess'))
    refreshList()
    editModalShow.value = false
    model.value = defaultModel()
  }
  catch {
    ms.error(t('common.networkError'))
  }
}

async function refreshList() {
  try {
    const [legacyResponse, folderResponse] = await Promise.all([
      getList<Common.ListResponse<Panel.ItemIconGroup[]>>(),
      listBookmarkFolders<Common.ListResponse<Bookmark.Folder[]>>(),
    ])
    const websiteGroups = legacyResponse.code === 0 ? legacyResponse.data.list.filter(group => group.groupType !== 'webpage') : []
    const bookmarkGroups = folderResponse.code === 0
      ? (folderResponse.data.list ?? []).map((folder, index) => ({
          id: Number(folder.id),
          title: folder.name ?? folder.title ?? String(folder.id),
          description: folder.description ?? '',
          groupType: 'webpage' as const,
          sort: folder.sort ?? index + 1,
        }))
      : []
    groups.value = [...websiteGroups, ...bookmarkGroups].sort((a, b) => Number(a.sort ?? 0) - Number(b.sort ?? 0))
    for (const group of groups.value) {
      if (group.id)
        group.groupType === 'webpage' ? loadBookmarkCount(group.id) : loadCount(group.id)
    }
  }
  catch { ms.error(t('common.networkError')) }
}

function loadCount(groupId: number) {
  getGroupItems<Common.ListResponse<Panel.ItemInfo[]>>(groupId).then(({ code, data }: { code: number, data: { list: Panel.ItemInfo[] } }) => {
    if (code === 0)
      counts.value[groupId] = data.list.length
  })
}

function loadBookmarkCount(folderId: number) {
  listBookmarks<Common.ListResponse<Bookmark.Info[]>>({ folderId }).then(({ code, data }) => {
    if (code === 0)
      counts.value[folderId] = data.list?.length ?? 0
  })
}

onMounted(() => {
  refreshList()
})
</script>

<template>
  <div class="gm-panel">
    <div class="gm-toolbar">
      <NButton size="small" type="primary" @click="openAdd">
        <template #icon>
          <LineIcon name="plus" :size="14" />
        </template>
        {{ $t('common.add') }}
      </NButton>
      <NButton v-if="!sortStatus" size="small" secondary @click="handleDragSort">
        <template #icon>
          <LineIcon name="grip-vertical" :size="14" />
        </template>
        {{ $t('common.sort') }}
      </NButton>
      <NButton v-else size="small" type="warning" @click="handleSaveSort">
        <template #icon>
          <LineIcon name="save" :size="14" />
        </template>
        {{ $t('common.saveSort') }}
      </NButton>
      <span class="gm-count">{{ groups.length }} {{ $t('ange.settings.groupsUnit') }}</span>
    </div>

    <div class="gm-list">
      <div v-if="groups.length === 0" class="gm-empty">
        <LineIcon name="folders" :size="26" />
        <p>{{ $t('ange.common.empty') }}</p>
      </div>
      <VueDraggable
        v-model="groups"
        item-key="sort"
        :animation="300"
        :disabled="!sortStatus"
        class="gm-drag"
      >
        <div
          v-for="item in groups"
          :key="item.id"
          class="gm-row"
          :class="{ draggable: sortStatus }"
        >
          <span v-if="sortStatus" class="gm-grip">
            <LineIcon name="grip-vertical" :size="14" />
          </span>
          <span class="gm-icon">
            <LineIcon :name="item.groupType === 'webpage' ? 'bookmark' : 'layout-grid'" :size="15" />
          </span>
          <span class="gm-main">
            <span class="gm-title">{{ item.title }}</span>
            <span v-if="item.description" class="gm-desc">{{ item.description }}</span>
          </span>
          <span class="gm-badge" :class="item.groupType === 'webpage' ? 'is-bookmark' : 'is-website'">
            {{ item.groupType === 'webpage' ? $t('ange.settings.groupBookmark') : $t('ange.settings.groupWebsite') }}
          </span>
          <span class="gm-items">{{ counts[item.id as number] ?? '…' }}</span>
          <span class="gm-actions">
            <button type="button" class="gm-btn" :title="$t('common.edit')" @click="openEdit(item)">
              <LineIcon name="square-pen" :size="14" />
            </button>
            <button type="button" class="gm-btn is-danger" :title="$t('common.delete')" @click="handleDelete(item)">
              <LineIcon name="trash-2" :size="14" />
            </button>
          </span>
        </div>
      </VueDraggable>
    </div>

    <NModal
      v-model:show="editModalShow"
      preset="card"
      style="width: min(420px, 94vw); border-radius: var(--sp-ui-radius-lg);"
      :title="editStatus === 1 ? $t('ange.settings.groupAdd') : $t('ange.settings.groupEdit')"
      :bordered="false"
      role="dialog"
      aria-modal="true"
    >
      <NForm :model="model" label-placement="top" size="small">
        <NFormItem :label="$t('apps.itemGroupManage.groupName')">
          <NInput v-model:value="model.title" :maxlength="50" show-count :placeholder="$t('form.required')" />
        </NFormItem>
        <NFormItem :label="$t('common.description')">
          <NInput v-model:value="model.description" type="textarea" :maxlength="200" :autosize="{ minRows: 2, maxRows: 4 }" />
        </NFormItem>
        <NFormItem :label="$t('ange.settings.groupType')">
          <NRadioGroup v-model:value="model.groupType">
            <NRadio value="website">
              {{ $t('ange.settings.groupWebsite') }}
            </NRadio>
            <NRadio value="webpage">
              {{ $t('ange.settings.groupBookmark') }}
            </NRadio>
          </NRadioGroup>
        </NFormItem>
      </NForm>
      <template #action>
        <div class="gm-modal-actions">
          <NButton size="small" quaternary @click="editModalShow = false">
            {{ $t('common.cancel') }}
          </NButton>
          <NButton size="small" type="primary" @click="handleSaveGroup">
            {{ $t('common.save') }}
          </NButton>
        </div>
      </template>
    </NModal>
  </div>
</template>

<style scoped>
.gm-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  height: 100%;
}

.gm-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
}

.gm-count {
  margin-left: auto;
  color: var(--sp-ink-muted);
  font-size: 11.5px;
}

.gm-list {
  flex: 1;
  min-height: 0;
  overflow: auto;
  border: 1px solid var(--sp-modal-muted-border);
  border-radius: var(--sp-ui-radius);
  background: var(--sp-modal-muted);
  padding: 8px;
}

.gm-drag {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.gm-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 11px;
  border: 1px solid var(--sp-modal-muted-border);
  border-radius: var(--sp-ui-radius-sm);
  background: var(--sp-modal-card);
  transition: border-color var(--sp-dur-fast) var(--sp-ease), background-color var(--sp-dur-fast) var(--sp-ease);
}

.gm-row:hover {
  border-color: var(--sp-hover-border);
}

.gm-row.draggable {
  cursor: move;
}

.gm-grip {
  color: var(--sp-ink-muted);
  display: inline-flex;
}

.gm-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 9px;
  background: var(--sp-modal-nav-hover);
  color: var(--sp-ink-secondary);
  flex-shrink: 0;
}

.gm-main {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.gm-title {
  color: var(--sp-ink);
  font-size: 13px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.gm-desc {
  color: var(--sp-ink-muted);
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.gm-badge {
  flex-shrink: 0;
  padding: 2px 8px;
  border-radius: var(--sp-ui-radius-pill);
  font-size: 10.5px;
  font-weight: 600;
}

.gm-badge.is-website {
  color: var(--sp-accent);
  background: var(--sp-accent-tint);
}

.gm-badge.is-bookmark {
  color: var(--sp-amber);
  background: color-mix(in srgb, var(--sp-amber) 14%, transparent);
}

.gm-items {
  flex-shrink: 0;
  min-width: 26px;
  text-align: center;
  color: var(--sp-ink-muted);
  font-family: var(--sp-font-mono);
  font-size: 11px;
  font-weight: 600;
  padding: 2px 6px;
  border-radius: var(--sp-ui-radius-pill);
  background: var(--sp-modal-nav-hover);
}

.gm-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

.gm-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--sp-ink-secondary);
  cursor: pointer;
  transition: background-color var(--sp-dur-fast) var(--sp-ease), color var(--sp-dur-fast) var(--sp-ease);
}

.gm-btn:hover {
  background: var(--sp-modal-nav-hover);
  color: var(--sp-ink);
}

.gm-btn.is-danger:hover {
  color: var(--sp-crimson);
}

.gm-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 40px 0;
  color: var(--sp-ink-muted);
}

.gm-empty p {
  margin: 0;
  font-size: 12px;
}

.gm-modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
