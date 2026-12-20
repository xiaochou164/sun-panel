<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { t } from '@/locales'

const props = defineProps<{
  hideSecond?: boolean
  dateShow?: boolean
}>()

interface CurrentDate {
  time: string
  date: string
  week: string
}

const currentDate = ref<CurrentDate>({
  time: '--:--',
  date: '------',
  week: '--',
})

function updateCurrentDate() {
  const now = new Date()
  const hours = String(now.getHours()).padStart(2, '0')
  const minutes = String(now.getMinutes()).padStart(2, '0')

  if (!props.hideSecond) {
    const seconds = String(now.getSeconds()).padStart(2, '0')
    currentDate.value.time = `${hours}:${minutes}:${seconds}`
  }
  else {
    currentDate.value.time = `${hours}:${minutes}`
  }

  const day = now.getDate()
  const month = now.getMonth() + 1
  const daysOfWeek = [
    t('deskModule.clock.sun'),
    t('deskModule.clock.mon'),
    t('deskModule.clock.tue'),
    t('deskModule.clock.wed'),
    t('deskModule.clock.thu'),
    t('deskModule.clock.fri'),
    t('deskModule.clock.sat'),
  ]
  currentDate.value.week = daysOfWeek[now.getDay()]
  currentDate.value.date = `${month}-${day}`
}

const intervalId = setInterval(updateClock, 1000)

function updateClock() {
  updateCurrentDate()
}

onMounted(() => {
  updateClock()
})

onBeforeUnmount(() => {
  clearInterval(intervalId)
})
</script>

<template>
  <div class="clock w-full text-center">
    <span class="clock-time">{{ currentDate.time }}</span>
    <div v-if="dateShow" class="clock-date-line">
      <span class="clock-date">{{ currentDate.date }}</span>
      <span class="clock-week">{{ currentDate.week }}</span>
    </div>
  </div>
</template>

<style scoped>
.clock {
  user-select: none;
}

.clock-time {
  display: block;
  color: var(--sp-bg-text);
  font-family: var(--sp-font-mono);
  font-size: 28px;
  font-weight: 600;
  letter-spacing: -.02em;
  line-height: 1.15;
  font-variant-numeric: tabular-nums;
  text-shadow: 0 2px 18px rgba(0, 0, 0, .45);
}

.clock-date-line {
  margin-top: 2px;
  color: var(--sp-bg-text-muted);
  font-size: 13px;
  letter-spacing: .01em;
  text-shadow: 0 1px 8px rgba(0, 0, 0, .35);
}

.clock-date {
  margin-right: 6px;
}

@media (max-width: 520px) {
  .clock-time {
    font-size: 24px;
  }
}
</style>
