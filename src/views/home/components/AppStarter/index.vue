<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useAuthStore } from '@/store'
import { AppLoader, LineIcon } from '@/components/common'
import { NModal } from 'naive-ui'
import { t } from '@/locales'

interface App {
  name: string
  componentName: string
  icon: string
  auth?: number
}

const props = defineProps<{
  visible: boolean
}>()

const emit = defineEmits<{
  (e: 'update:visible', visible: boolean): void
}>()

const componentName = ref('ThemeLanguage')

const apps = ref<App[]>([
  { name: t('ange.settings.themeLanguage'), componentName: 'ThemeLanguage', icon: 'sparkles' },
  { name: t('ange.settings.appearance'), componentName: 'Style', icon: 'paintbrush' },
  { name: t('ange.settings.groups'), componentName: 'ItemGroupManage', icon: 'folders' },
  { name: t('ange.settings.uploads'), componentName: 'UploadFileManager', icon: 'file-box' },
  { name: t('ange.settings.multiLink'), componentName: 'MultiLinkManage', icon: 'layers' },
  { name: t('ange.settings.importExport'), componentName: 'ImportExport', icon: 'arrow-left-right' },
  { name: t('ange.settings.userInfo'), componentName: 'UserInfo', icon: 'user' },
  { name: t('ange.settings.about'), componentName: 'About', icon: 'info' },
])

const authStore = useAuthStore()

const show = computed({
  get: () => props.visible,
  set: (visible: boolean) => {
    emit('update:visible', visible)
  },
})

const currentApp = computed(() => apps.value.find(app => app.componentName === componentName.value))

function handleClickApp(item: App) {
  componentName.value = item.componentName
}

onMounted(() => {
  if (Number(authStore.userInfo?.role) === 1) {
    apps.value.push(
      { name: t('ange.settings.users'), componentName: 'Users', icon: 'users', auth: 1 },
      { name: t('ange.settings.sso'), componentName: 'SsoConfig', icon: 'shield-check', auth: 1 },
      { name: t('ange.settings.openApi'), componentName: 'OpenApiConfig', icon: 'plug', auth: 1 },
    )
  }
})
</script>

<template>
  <NModal
    v-model:show="show"
    preset="card"
    style="width: min(960px, 94vw);"
    class="sp-settings-modal"
    :bordered="false"
    role="dialog"
    aria-modal="true"
    @after-leave="componentName = 'ThemeLanguage'"
  >
    <template #header>
      <div class="sp-settings-head">
        <span class="sp-settings-crumb-root">{{ $t('appLauncher.title') }}</span>
        <LineIcon name="chevron-right" :size="14" class="sp-settings-crumb-sep" />
        <span class="sp-settings-crumb-current">{{ currentApp?.name ?? '' }}</span>
      </div>
    </template>
    <template #header-extra>
      <button type="button" class="sp-settings-close" :aria-label="$t('ange.common.close')" @click="show = false">
        <LineIcon name="x" :size="16" />
      </button>
    </template>

    <div class="sp-settings-body">
      <aside class="sp-settings-rail" aria-label="settings sections">
        <button
          v-for="item in apps"
          :key="item.componentName"
          type="button"
          class="sp-settings-nav"
          :class="{ active: componentName === item.componentName }"
          @click="handleClickApp(item)"
        >
          <LineIcon :name="item.icon" :size="15" class="sp-settings-nav-icon" />
          <span class="sp-settings-nav-label">{{ item.name }}</span>
        </button>
      </aside>
      <div class="sp-settings-content">
        <AppLoader :component-name="componentName" class="sp-settings-loader" />
      </div>
    </div>
  </NModal>
</template>

<style>
.sp-settings-modal .n-card__content {
  padding: 0 0 12px;
}

.sp-settings-modal .n-card-header {
  padding: 14px 18px 10px 20px;
  border-bottom: 1px solid var(--sp-modal-muted-border);
}
</style>

<style scoped>
.sp-settings-head {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.sp-settings-crumb-root {
  color: var(--sp-ink-muted);
  font-size: 12.5px;
  font-weight: 550;
}

.sp-settings-crumb-sep {
  color: var(--sp-ink-muted);
  opacity: .7;
}

.sp-settings-crumb-current {
  color: var(--sp-ink);
  font-size: 13px;
  font-weight: 650;
  letter-spacing: -.01em;
}

.sp-settings-close {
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
  transition: background-color var(--sp-dur-fast) var(--sp-ease), color var(--sp-dur-fast) var(--sp-ease);
}

.sp-settings-close:hover {
  background: var(--sp-control-subtle);
  color: var(--sp-ink);
}

.sp-settings-body {
  display: flex;
  gap: 0;
  height: min(600px, 72vh);
}

.sp-settings-rail {
  width: 178px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 8px;
  border-right: 1px solid var(--sp-modal-muted-border);
  overflow: auto;
}

.sp-settings-nav {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  height: 34px;
  padding: 0 10px;
  border: 0;
  border-radius: var(--sp-ui-radius-xs);
  background: transparent;
  color: var(--sp-ink-secondary);
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 500;
  text-align: left;
  cursor: pointer;
  transition: background-color var(--sp-dur-fast) var(--sp-ease), color var(--sp-dur-fast) var(--sp-ease), box-shadow var(--sp-dur-fast) var(--sp-ease);
}

.sp-settings-nav:hover {
  background: var(--sp-modal-nav-hover);
  color: var(--sp-ink);
}

.sp-settings-nav.active {
  background: var(--sp-modal-nav-active);
  color: var(--sp-ink);
  font-weight: 600;
  box-shadow: var(--sp-shadow-sm);
}

.sp-settings-nav-icon {
  flex-shrink: 0;
  opacity: .85;
}

.sp-settings-nav-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sp-settings-content {
  flex: 1;
  min-width: 0;
  overflow: auto;
  padding: 12px 14px;
}

.sp-settings-loader {
  height: 100%;
}

@media (max-width: 700px) {
  .sp-settings-body {
    flex-direction: column;
    height: min(640px, 76vh);
  }

  .sp-settings-rail {
    width: 100%;
    flex-direction: row;
    overflow-x: auto;
    overflow-y: hidden;
    padding: 6px 8px;
    border-right: 0;
    border-bottom: 1px solid var(--sp-modal-muted-border);
  }

  .sp-settings-nav {
    width: auto;
    flex-shrink: 0;
  }

  .sp-settings-nav-label {
    max-width: 110px;
  }

  .sp-settings-content {
    padding: 10px;
  }
}
</style>
