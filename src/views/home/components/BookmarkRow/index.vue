<script setup lang="ts">
import { ItemIcon, LineIcon } from '@/components/common'

defineProps<{
  item: Panel.ItemInfo
  allowEdit?: boolean
}>()

const emit = defineEmits<{
  (e: 'open', item: Panel.ItemInfo, event?: MouseEvent): void
  (e: 'edit', item: Panel.ItemInfo): void
  (e: 'delete', item: Panel.ItemInfo): void
  (e: 'pin', item: Panel.ItemInfo): void
  (e: 'contextmenu', event: MouseEvent, item: Panel.ItemInfo): void
}>()

function handleClick(event: MouseEvent, item: Panel.ItemInfo) {
  emit('open', item, event)
}

function handleContext(event: MouseEvent, item: Panel.ItemInfo) {
  emit('contextmenu', event, item)
}
</script>

<template>
  <div
    class="bookmark-row"
    :title="item.description || item.title"
    @click="handleClick($event, item)"
    @contextmenu="handleContext($event, item)"
  >
    <div class="bookmark-row-icon">
      <ItemIcon :item-icon="item.icon" :fallback-url="item.url" :size="30" />
    </div>

    <div class="bookmark-row-main">
      <div class="bookmark-row-title-line">
        <LineIcon v-if="item.pinned" name="pin" :size="13" class="bookmark-row-pin" />
        <span class="bookmark-row-title">{{ item.title }}</span>
        <span v-if="item.url" class="bookmark-row-host">{{ safeHost(item.url) }}</span>
      </div>
      <div v-if="item.description || item.note" class="bookmark-row-desc">
        {{ item.description || item.note }}
      </div>
    </div>

    <div v-if="item.extraLinks && item.extraLinks.length" class="bookmark-row-links">
      <span class="bookmark-row-badge">+{{ item.extraLinks.length }}</span>
    </div>

    <div v-if="allowEdit" class="bookmark-row-actions" @click.stop>
      <button type="button" class="bookmark-row-btn" :title="$t('ange.home.pin')" :aria-label="$t('ange.home.pin')" @click="emit('pin', item)">
        <LineIcon :name="item.pinned ? 'pin-off' : 'pin'" :size="14" />
      </button>
      <button type="button" class="bookmark-row-btn" :title="$t('common.edit')" :aria-label="$t('common.edit')" @click="emit('edit', item)">
        <LineIcon name="square-pen" :size="14" />
      </button>
      <button type="button" class="bookmark-row-btn is-danger" :title="$t('common.delete')" :aria-label="$t('common.delete')" @click="emit('delete', item)">
        <LineIcon name="trash-2" :size="14" />
      </button>
    </div>
  </div>
</template>

<script lang="ts">
export default {
  methods: {
    safeHost(url?: string) {
      if (!url)
        return ''
      try {
        const u = new URL(url, window.location.origin)
        return u.host || url
      }
      catch {
        return url
      }
    },
  },
}
</script>

<style scoped>
.bookmark-row {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 11px;
  width: 100%;
  height: 44px;
  padding: 0 10px;
  border: 1px solid transparent;
  border-radius: var(--sp-ui-radius-sm);
  cursor: pointer;
  transition: background-color var(--sp-dur-fast) var(--sp-ease), border-color var(--sp-dur-fast) var(--sp-ease), box-shadow var(--sp-dur-fast) var(--sp-ease);
}

.bookmark-row:hover {
  background: var(--sp-control-bg);
  border-color: var(--sp-bg-border);
  -webkit-backdrop-filter: var(--sp-control-blur);
  backdrop-filter: var(--sp-control-blur);
}

.bookmark-row-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  border-radius: 10px;
  background: var(--sp-icon-surface-bg);
  border: 1px solid var(--sp-bg-border);
  overflow: hidden;
}

.bookmark-row-icon :deep(.n-avatar) {
  border-radius: 8px;
}

.bookmark-row-main {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.bookmark-row-title-line {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.bookmark-row-pin {
  flex-shrink: 0;
  color: var(--sp-accent);
}

.bookmark-row-title {
  overflow: hidden;
  color: var(--sp-bg-text);
  font-size: 13px;
  font-weight: 550;
  letter-spacing: -.005em;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-shadow: 0 1px 6px rgba(0, 0, 0, .35);
}

.bookmark-row-host {
  flex-shrink: 0;
  max-width: 40%;
  overflow: hidden;
  color: var(--sp-bg-text-muted);
  font-family: var(--sp-font-mono);
  font-size: 10.5px;
  text-overflow: ellipsis;
  white-space: nowrap;
  opacity: .75;
}

.bookmark-row-desc {
  overflow: hidden;
  color: var(--sp-bg-text-muted);
  font-size: 11px;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
  opacity: .8;
}

.bookmark-row-links {
  flex-shrink: 0;
}

.bookmark-row-badge {
  display: inline-flex;
  align-items: center;
  height: 18px;
  padding: 0 6px;
  border-radius: var(--sp-ui-radius-pill);
  background: var(--sp-accent-tint);
  color: var(--sp-bg-text-muted);
  font-size: 10px;
  font-weight: 600;
}

.bookmark-row-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
  opacity: 0;
  transition: opacity var(--sp-dur-fast) var(--sp-ease);
}

.bookmark-row:hover .bookmark-row-actions {
  opacity: 1;
}

.bookmark-row-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--sp-bg-text-muted);
  cursor: pointer;
  transition: background-color var(--sp-dur-fast) var(--sp-ease), color var(--sp-dur-fast) var(--sp-ease);
}

.bookmark-row-btn:hover {
  background: var(--sp-control-bg-hover);
  color: var(--sp-bg-text);
}

.bookmark-row-btn.is-danger:hover {
  color: var(--sp-crimson);
}
@media (max-width: 600px) {
  .bookmark-row {
    min-height: 52px;
    height: auto;
    padding: 6px 8px;
    gap: 8px;
  }

  .bookmark-row-host {
    display: none;
  }

  .bookmark-row-actions {
    opacity: 1;
  }

  .bookmark-row-btn {
    width: 28px;
    height: 28px;
  }
}
</style>
