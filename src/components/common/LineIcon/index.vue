<script setup lang="ts">
import { computed } from 'vue'
import { icons } from './icons'

const props = withDefaults(defineProps<{
  name: string
  size?: number | string
  strokeWidth?: number
}>(), {
  size: '1em',
  strokeWidth: 1.8,
})

const markup = computed(() => icons[props.name] ?? icons['circle-help'])
</script>

<template>
  <svg
    class="sp-line-icon"
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    :width="size"
    :height="size"
    fill="none"
    stroke="currentColor"
    :stroke-width="strokeWidth"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    v-html="markup"
  />
</template>

<style scoped>
.sp-line-icon {
  display: inline-block;
  flex-shrink: 0;
  vertical-align: -0.125em;
  overflow: visible;
}
</style>
