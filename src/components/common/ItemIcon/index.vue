<script setup lang="ts">
import { NAvatar, NImage } from 'naive-ui'
import { computed, ref, watch, withDefaults } from 'vue'
import { SvgIcon, SvgIconOnline } from '@/components/common'

interface Prop {
  itemIcon?: Panel.ItemIcon | null
  size?: number // 默认70
  forceBackground?: string // 强制背景色
}

const props = withDefaults(defineProps<Prop>(), { size: 70 })
const defaultBackground = '#2a2a2a6b'
const defaultStyle = ref({
  width: `${props.size}px`,
  height: `${props.size}px`,
})
const iconExt = computed(() => {
  return props.itemIcon?.src?.split('.').pop()
})
const failedSrc = ref<string | null>(null)
const imageFailed = computed(() => {
  return props.itemIcon?.itemType === 2 && Boolean(props.itemIcon?.src) && failedSrc.value === props.itemIcon?.src
})
watch(() => props.itemIcon?.src, () => {
  failedSrc.value = null
})
function handleImageError() {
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
          <div v-else-if="iconExt === 'svg'" :style="{ backgroundColor: (forceBackground ?? itemIcon?.backgroundColor) || defaultBackground, ...defaultStyle }" class="flex justify-center items-center">
            <img :src="itemIcon?.src" class="w-[35px] h-[35px]" referrerpolicy="no-referrer" @error="handleImageError">
          </div>
          <NImage v-else :style="{ backgroundColor: (forceBackground ?? itemIcon?.backgroundColor) || defaultBackground, ...defaultStyle }" :src="itemIcon?.src" :img-props="{ referrerpolicy: 'no-referrer' }" preview-disabled @error="handleImageError" />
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
