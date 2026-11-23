<script setup lang="ts">
defineProps<{
  selectedCount: number
  runningCount: number
  queuedCount: number
  cancelLabel?: string
}>()

defineEmits<{ cancel: [] }>()
</script>

<template>
  <div v-if="selectedCount > 0 || runningCount + queuedCount > 0" class="operation-bar">
    <n-space v-if="selectedCount > 0" align="center" :size="8" wrap>
      <n-text strong class="selected-count">已选 {{ selectedCount }} 项</n-text>
      <slot name="actions" />
    </n-space>
    <n-space
      v-if="runningCount + queuedCount > 0"
      align="center"
      :size="8"
      class="queue-status"
    >
      <span class="pulse-dot" aria-hidden="true" />
      <n-text depth="3" role="status" aria-live="polite">
        执行中 {{ runningCount }}，等待 {{ queuedCount }}
      </n-text>
      <n-button
        size="tiny"
        :disabled="queuedCount === 0"
        :aria-label="cancelLabel ?? '取消所有等待中的操作'"
        @click="$emit('cancel')"
      >
        取消
      </n-button>
    </n-space>
  </div>
</template>

<style scoped>
.operation-bar {
  min-height: 44px;
  margin-bottom: 12px;
  padding: 8px 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  background: var(--surface-1);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  box-shadow: var(--rim-highlight);
}
.selected-count {
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.queue-status {
  flex: none;
  margin-left: auto;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.pulse-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--focus-ring);
  box-shadow: 0 0 8px var(--focus-ring);
  animation: pulse 1.4s ease-in-out infinite;
}
@keyframes pulse {
  0%,
  100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.45;
    transform: scale(0.82);
  }
}
@media (max-width: 640px) {
  .operation-bar {
    align-items: flex-start;
    flex-direction: column;
  }
  .queue-status {
    margin-left: 0;
  }
}
</style>
