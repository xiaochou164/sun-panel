<script setup lang="ts">
import { computed } from 'vue'
import { ItemIcon } from '@/components/common'
import { PanelPanelConfigStyleEnum } from '@/enums'

interface Prop {
  itemInfo?: Panel.ItemInfo
  size?: number
  forceBackground?: string
  iconTextColor?: string
  iconTextInfoHideDescription: boolean
  iconTextIconHideTitle: boolean
  iconStyle: PanelPanelConfigStyleEnum
}

const props = withDefaults(defineProps<Prop>(), {
  size: 70,
})

const defaultBackground = '#2a2a2a6b'

const calculateLuminance = (color: string) => {
  const hex = color.replace(/^#/, '')
  const r = Number.parseInt(hex.substring(0, 2), 16)
  const g = Number.parseInt(hex.substring(2, 4), 16)
  const b = Number.parseInt(hex.substring(4, 6), 16)
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255
}

const iconStyleValue = computed(() => Number(props.iconStyle))

const textColor = computed(() => {
  const luminance = calculateLuminance(props.itemInfo?.icon?.backgroundColor || defaultBackground)
  return luminance > 0.5 ? '#111827' : '#FFFFFF'
})
</script>

<template>
  <div class="app-icon w-full">
    <!-- 详情图标 -->
    <div
      v-if="iconStyleValue === PanelPanelConfigStyleEnum.info"
      class="tile-detail"
      :style="{ background: itemInfo?.icon?.backgroundColor || defaultBackground }"
    >
      <div class="tile-detail-icon">
        <ItemIcon :item-icon="itemInfo?.icon" :fallback-url="itemInfo?.url" force-background="transparent" :size="36" />
      </div>
      <div class="tile-detail-text" :style="{ color: (iconTextColor === '#ffffff') ? textColor : iconTextColor }">
        <div class="tile-detail-title">
          {{ itemInfo?.title }}
        </div>
        <div v-if="!iconTextInfoHideDescription && itemInfo?.description" class="tile-detail-desc">
          {{ itemInfo?.description }}
        </div>
      </div>
    </div>

    <!-- 极简(小)图标（APP） -->
    <div v-if="iconStyleValue !== PanelPanelConfigStyleEnum.info" class="tile-compact">
      <div class="tile-compact-surface">
        <ItemIcon :item-icon="itemInfo?.icon" :fallback-url="itemInfo?.url" force-background="transparent" :size="36" />
      </div>
      <div v-if="!iconTextIconHideTitle" class="tile-compact-title">
        {{ itemInfo?.title }}
      </div>
    </div>
  </div>
</template>

<style scoped>
.app-icon {
  min-width: 0;
  user-select: none;
}

/* compact tile, AnGe style: 60x60, 36x36 icon, title below */
.tile-compact {
  width: 60px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
}

.tile-compact-surface {
  width: 60px;
  height: 60px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--sp-ui-radius);
  background: var(--sp-icon-surface-bg);
  -webkit-backdrop-filter: var(--sp-icon-surface-blur);
  backdrop-filter: var(--sp-icon-surface-blur);
  border: 1px solid var(--sp-bg-border);
  box-shadow: var(--sp-shadow-sm);
  overflow: hidden;
  transition: transform var(--sp-dur-fast) var(--sp-ease), background-color var(--sp-dur-fast) var(--sp-ease), border-color var(--sp-dur-fast) var(--sp-ease), box-shadow var(--sp-dur-fast) var(--sp-ease);
}

.tile-compact-surface:hover {
  transform: translateY(-2px);
  background: var(--sp-icon-surface-bg-hover);
  border-color: var(--sp-hover-border);
  box-shadow: var(--sp-control-hover-glow);
}

.tile-compact-surface :deep(.n-avatar) {
  border-radius: 12px;
}

.tile-compact-title {
  max-width: 60px;
  overflow: hidden;
  color: var(--sp-bg-text);
  font-size: 12px;
  font-weight: 500;
  line-height: 1.35;
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-shadow: 0 1px 8px rgba(0, 0, 0, .4);
}

/* detail card */
.tile-detail {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 84px;
  padding: 12px 14px;
  border: 1px solid var(--sp-bg-border);
  border-radius: var(--sp-ui-radius);
  box-shadow: var(--sp-shadow-sm);
  overflow: hidden;
  transition: transform var(--sp-dur-fast) var(--sp-ease), border-color var(--sp-dur-fast) var(--sp-ease), box-shadow var(--sp-dur-fast) var(--sp-ease);
}

.tile-detail:hover {
  transform: translateY(-2px);
  border-color: var(--sp-hover-border);
  box-shadow: var(--sp-control-hover-glow);
}

.tile-detail-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 60px;
  height: 60px;
  flex-shrink: 0;
  border-radius: 13px;
  overflow: hidden;
}

.tile-detail-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.tile-detail-title {
  overflow: hidden;
  font-size: 14px;
  font-weight: 600;
  letter-spacing: -.01em;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tile-detail-desc {
  overflow: hidden;
  font-size: 12px;
  line-height: 1.5;
  opacity: .78;
  text-overflow: ellipsis;
  white-space: nowrap;
}
@media (max-width: 480px) {
  .tile-detail {
    gap: 9px;
    min-height: 72px;
    padding: 9px 10px;
  }

  .tile-detail-icon {
    width: 48px;
    height: 48px;
  }
}
</style>
