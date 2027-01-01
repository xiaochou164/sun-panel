<script setup lang="ts">
import { NAvatar, NImage } from 'naive-ui'
import { computed, ref, watch, withDefaults } from 'vue'
import { SvgIcon, SvgIconOnline } from '@/components/common'
import { usePanelState } from '@/store'

interface Prop {
  itemIcon?: Panel.ItemIcon | null
  size?: number // 默认70
  forceBackground?: string // 强制背景色
  fallbackUrl?: string
}

const props = withDefaults(defineProps<Prop>(), { size: 70 })
const panelState = usePanelState()
const defaultStyle = ref({
  width: `${props.size}px`,
  height: `${props.size}px`,
})
const iconExt = computed(() => {
  return props.itemIcon?.src?.split('.').pop()
})
const failedSrc = ref<string | null>(null)
const fallbackSrc = ref<string | null>(null)
const fallbackIconUrl = computed(() => {
  if (!props.fallbackUrl)
    return null
  try {
    return `${new URL(props.fallbackUrl).origin}/favicon.ico`
  }
  catch {
    return null
  }
})
const displaySrc = computed(() => fallbackSrc.value || props.itemIcon?.src || '')
const defaultBackground = computed(() => `rgba(30, 41, 59, ${Math.max(0, Math.min(100, Number(panelState.panelConfig.iconBackgroundOpacity ?? 12))) / 100})`)
const imageBackground = computed(() => props.forceBackground ?? props.itemIcon?.backgroundColor ?? 'transparent')
const imageFailed = computed(() => {
  return props.itemIcon?.itemType === 2 && Boolean(props.itemIcon?.src) && failedSrc.value === props.itemIcon?.src && !fallbackSrc.value
})
watch(() => props.itemIcon?.src, () => {
  failedSrc.value = null
  fallbackSrc.value = null
})
function handleImageError() {
  if (fallbackSrc.value) {
    fallbackSrc.value = null
    if (props.itemIcon?.src)
      failedSrc.value = props.itemIcon.src
    return
  }
  if (fallbackIconUrl.value && !fallbackSrc.value) {
    fallbackSrc.value = fallbackIconUrl.value
    return
  }
  if (props.itemIcon?.src)
    failedSrc.value = props.itemIcon.src
}
</script>

<template>
  <div class="item-icon" :style="defaultStyle">
    <slot>
      <template v-if="itemIcon">
        <template v-if="itemIcon?.itemType === 1">
          <NAvatar :size="props.size" :style="{ backgroundColor: (forceBackground ?? itemIcon?.backgroundColor) || defaultBackground }">
            {{ itemIcon.text }}
          </NAvatar>
        </template>

        <template v-else-if="itemIcon?.itemType === 2">
          <template v-if="imageFailed">
            <NAvatar :size="props.size" :style="{ backgroundColor: (forceBackground ?? itemIcon?.backgroundColor) || defaultBackground }">
              <SvgIcon style="font-size: 35px;" icon="majesticons-applications" />
            </NAvatar>
          </template>
          <div v-else-if="fallbackSrc" :style="{ backgroundColor: imageBackground, ...defaultStyle }" class="flex justify-center items-center">
            <img :src="fallbackSrc" class="w-[35px] h-[35px]" referrerpolicy="no-referrer" @error="handleImageError">
          </div>
          <div v-else-if="iconExt === 'svg' && !fallbackSrc" :style="{ backgroundColor: imageBackground, ...defaultStyle }" class="flex justify-center items-center">
            <img :src="displaySrc" class="w-[35px] h-[35px]" referrerpolicy="no-referrer" @error="handleImageError">
          </div>
          <NImage v-else :style="{ backgroundColor: imageBackground, ...defaultStyle }" :src="displaySrc" :img-props="{ referrerpolicy: 'no-referrer' }" preview-disabled @error="handleImageError" />
        </template>

        <template v-else-if="itemIcon?.itemType === 3">
            <NAvatar :size="props.size" :style="{ backgroundColor: (forceBackground ?? itemIcon?.backgroundColor) || defaultBackground }">
            <SvgIconOnline style="font-size: 35px;" :icon="itemIcon.text" />
          </NAvatar>
        </template>
      </template>

      <template v-else>
        <NAvatar :size="props.size" />
      </template>
    </slot>
  </div>
</template>
