<script setup lang="ts">
import { NAlert, NButton, NButtonGroup, NCard, NEllipsis, NGrid, NGridItem, NImage, NImageGroup, NInput, NSpin, useDialog, useMessage } from 'naive-ui'
import { onMounted, ref } from 'vue'
import { deletes, getList } from '@/api/system/file'
import { edit as editItemIcon, getListByGroupId, getSiteFavicon } from '@/api/panel/itemIcon'
import { getList as getIconGroups } from '@/api/panel/itemIconGroup'
import { set as savePanelConfig } from '@/api/panel/userConfig'
import { RoundCardModal, SvgIcon } from '@/components/common'
import { copyToClipboard, timeFormat } from '@/utils/cmn'
import { t } from '@/locales'
import { usePanelState } from '@/store'

interface InfoModalState {
  title: string
  show: boolean
  fileInfo: File.Info | null
}
const imageList = ref<File.Info[]>([])
const ms = useMessage()
const dialog = useDialog()
const panelStore = usePanelState()
const loading = ref(false)
const faviconUrl = ref('')
const faviconLoading = ref(false)
const bulkLoading = ref(false)
const bulkProgress = ref('')
const infoModalState = ref<InfoModalState>({
  show: false,
  title: '',
  fileInfo: null,
})

async function getFileList() {
  loading.value = true
  const { data } = await getList<Common.ListResponse<File.Info[]>>()
  imageList.value = data.list
  loading.value = false
}

async function fetchFavicon() {
  const url = faviconUrl.value.trim()
  if (!url) {
    ms.warning(t('apps.uploadsFileManager.enterUrl'))
    return
  }
  faviconLoading.value = true
  try {
    const { code, msg } = await getSiteFavicon<{ iconUrl: string }>(url)
    if (code === 0) {
      faviconUrl.value = ''
      await getFileList()
      ms.success(t('apps.uploadsFileManager.fetchSuccess'))
    }
    else {
      ms.error(msg || t('apps.uploadsFileManager.fetchFailed'))
    }
  }
  catch {
    ms.error(t('apps.uploadsFileManager.fetchFailed'))
  }
  finally {
    faviconLoading.value = false
  }
}

async function fetchAllItemIcons() {
  if (bulkLoading.value)
    return
  bulkLoading.value = true
  bulkProgress.value = ''
  let total = 0
  let success = 0
  let failed = 0
  try {
    const groupsResponse = await getIconGroups<Common.ListResponse<Panel.ItemIconGroup[]>>()
    const groups = groupsResponse.data?.list || []
    const items: Panel.ItemInfo[] = []
    for (const group of groups) {
      const response = await getListByGroupId<Common.ListResponse<Panel.ItemInfo[]>>(group.id)
      items.push(...(response.data?.list || []))
    }
    total = items.filter(item => Boolean(item.url)).length
    for (const item of items) {
      if (!item.url)
        continue
      bulkProgress.value = `${success + failed}/${total}`
      try {
        const favicon = await getSiteFavicon<{ iconUrl: string }>(item.url)
        if (favicon.code !== 0 || !favicon.data?.iconUrl) {
          failed++
          continue
        }
        const result = await editItemIcon({ ...item, icon: { itemType: 2, src: favicon.data.iconUrl } })
        result.code === 0 ? success++ : failed++
      }
      catch {
        failed++
      }
    }
    await getFileList()
    ms.success(`${t('apps.uploadsFileManager.bulkSuccess')}: ${success}, ${t('apps.uploadsFileManager.bulkFailed')}: ${failed}`)
  }
  catch {
    ms.error(t('apps.uploadsFileManager.fetchFailed'))
  }
  finally {
    bulkLoading.value = false
    bulkProgress.value = ''
  }
}

async function copyImageUrl(text: string) {
  const res = await copyToClipboard(text)
  if (res)
    ms.success(t('apps.uploadsFileManager.copySuccess'))

  else
    ms.error(t('apps.uploadsFileManager.copyFailed'))
}

function handleDelete(id: number) {
  dialog.warning({
    title: t('common.warning'),
    content: t('apps.uploadsFileManager.deleteWarningText'),
    positiveText: t('common.confirm'),
    negativeText: t('common.cancel'),
    onPositiveClick: () => {
      deletesImges(id)
    },
  })
}

async function deletesImges(id: number) {
  try {
    const { code, msg } = await deletes([id])
    if (code === 0) {
      getFileList()
      ms.success(t('common.success'))
    }
    else {
      ms.error(`${t('common.failed')}:${msg}`)
    }
  }
  catch (error) {
    ms.error(t('common.failed'))
  }
}

function handleInfoClick(fileInfo: File.Info) {
  infoModalState.value.fileInfo = fileInfo
  infoModalState.value.show = true
}

function handleSetWallpaper(imgSrc: string) {
  panelStore.panelConfig.backgroundImageSrc = imgSrc
  savePanelConfig({ panel: panelStore.panelConfig })
}

onMounted(() => {
  getFileList()
})
</script>

<template>
  <div class="bg-slate-200 dark:bg-zinc-900 p-2 h-full">
    <NSpin v-show="loading" size="small" />
    <NAlert type="info" :bordered="false">
      {{ $t('apps.uploadsFileManager.alertText') }}
    </NAlert>
    <div class="flex items-center gap-2 mt-2">
      <NInput v-model:value="faviconUrl" :placeholder="$t('apps.uploadsFileManager.urlPlaceholder')" clearable @keyup.enter="fetchFavicon" />
      <NButton type="primary" :loading="faviconLoading" @click="fetchFavicon">
        {{ $t('apps.uploadsFileManager.fetchFavicon') }}
      </NButton>
      <NButton secondary :loading="bulkLoading" @click="fetchAllItemIcons">
        {{ bulkLoading && bulkProgress ? `${$t('apps.uploadsFileManager.fetchAll') } (${bulkProgress})` : $t('apps.uploadsFileManager.fetchAll') }}
      </NButton>
    </div>
    <div class="flex justify-center mt-2">
      <div v-if="imageList.length === 0 && !loading" class="flex">
        {{ $t('apps.uploadsFileManager.nothingText') }}
      </div>
      <NImageGroup v-else>
        <NGrid cols="2 300:2 600:4 900:6 1100:9" :x-gap="5" :y-gap="5">
          <NGridItem v-for=" item, index in imageList" :key="index">
            <NCard size="small" style="border-radius: 5px;" :bordered="true">
              <template #cover>
                <div class="card transparent-grid">
                  <NImage :lazy="true" style="object-fit: contain;height: 100%;" :src="item.src" />
                </div>
              </template>
              <template #footer>
                <span class="text-xs">
                  <NEllipsis>
                    {{ item.fileName }}
                  </NEllipsis>
                </span>
                <div class="flex justify-center mt-[10px]">
                  <NButtonGroup>
                    <NButton size="tiny" tertiary style="cursor: pointer;" :title="$t('apps.uploadsFileManager.copyLink')" @click="copyImageUrl(item.src)">
                      <template #icon>
                        <SvgIcon icon="ion-copy" />
                      </template>
                    </NButton>
                    <NButton size="tiny" tertiary style="cursor: pointer;" :title="timeFormat(item.createTime)" @click="handleInfoClick(item)">
                      <template #icon>
                        <SvgIcon icon="mdi-information-box-outline" />
                      </template>
                    </NButton>
                    <NButton size="tiny" tertiary style="cursor: pointer;" :title="$t('apps.uploadsFileManager.setWallpaper')" @click="handleSetWallpaper(item.src)">
                      <template #icon>
                        <SvgIcon icon="lucide:wallpaper" />
                      </template>
                    </NButton>
                    <NButton size="tiny" tertiary type="error" style="cursor: pointer;" :title="$t('common.delete')" @click="handleDelete(item.id as number)">
                      <template #icon>
                        <SvgIcon icon="material-symbols-delete" />
                      </template>
                    </NButton>
                  </NButtonGroup>
                </div>
              </template>
            </NCard>
          </NGridItem>
        </NGrid>
      </NImageGroup>
    </div>

    <RoundCardModal v-model:show="infoModalState.show" style="max-width: 300px;" size="small" :title="$t('apps.uploadsFileManager.infoTitle')">
      <div>
        <div>
          <div class="mb-2">
            <span class="text-slate-500">
              {{ $t('apps.uploadsFileManager.fileName') }}
            </span>
            <div class="text-xs">
              {{ infoModalState.fileInfo?.fileName }}
            </div>
          </div>
          <div class="mb-2">
            <span class="text-slate-500">
              {{ $t('apps.uploadsFileManager.path') }}
            </span>
            <div class="text-xs">
              {{ infoModalState.fileInfo?.src }}
            </div>
          </div>
          <div class="mb-2">
            <span class="text-slate-500">
              {{ $t('apps.uploadsFileManager.uploadTime') }}
            </span>
            <div class="text-xs">
              {{ timeFormat(infoModalState.fileInfo?.createTime) }}
            </div>
          </div>
        </div>
      </div>
    </RoundCardModal>
  </div>
</template>

<style scoped>
.card {
  display: flex;
  justify-content: center;
  align-items: center;
  height: 80px;
}

.transparent-grid {
  background-image: linear-gradient(45deg, #f0f0f0 25%, transparent 25%, transparent 75%, #f0f0f0 75%),
    linear-gradient(45deg, #f0f0f0 25%, transparent 25%, transparent 75%, #f0f0f0 75%);
  background-size: 16px 16px;
  background-position: 0 0, 8px 8px;
}
</style>
