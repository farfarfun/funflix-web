<script setup lang="ts">
import { computed } from 'vue'

export interface BreakdownRow {
  key: string
  label: string
  value: number
}

const props = defineProps<{
  rows: BreakdownRow[]
  colors?: Record<string, string>
  clickable?: boolean
}>()

const emit = defineEmits<{ select: [row: BreakdownRow] }>()

const max = computed(() => Math.max(...props.rows.map((r) => r.value), 1))
const sum = computed(() => props.rows.reduce((acc, r) => acc + r.value, 0))

function sharePct(value: number): string {
  if (sum.value <= 0) return '0%'
  const pct = (value / sum.value) * 100
  return pct >= 10 ? `${Math.round(pct)}%` : `${pct.toFixed(1)}%`
}
</script>

<template>
  <n-text v-if="rows.length === 0" depth="3">（无记录）</n-text>
  <component
    :is="clickable ? 'button' : 'div'"
    v-for="row in rows"
    v-else
    :key="row.key"
    :type="clickable ? 'button' : undefined"
    class="row"
    :class="{ clickable }"
    @click="clickable ? emit('select', row) : undefined"
  >
    <span class="label" :title="row.label">{{ row.label }}</span>
    <n-progress
      type="line"
      :percentage="(row.value / max) * 100"
      :show-indicator="false"
      :height="6"
      :border-radius="3"
      :color="colors?.[row.key] ?? '#6D5EF8'"
      class="bar"
    />
    <span class="pct">{{ sharePct(row.value) }}</span>
    <strong class="value">{{ row.value.toLocaleString('zh-CN') }}</strong>
  </component>
</template>

<style scoped>
.row {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 8px;
  margin: 0 -8px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 13px;
  text-align: left;
  font-variant-numeric: tabular-nums;
}
.row.clickable {
  cursor: pointer;
  transition: background 0.15s var(--ease);
}
.row.clickable:hover {
  background: var(--surface-2);
}
.label {
  width: 96px;
  flex: none;
  opacity: 0.8;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bar {
  flex: 1;
}
.pct {
  width: 42px;
  flex: none;
  text-align: right;
  font-size: 11.5px;
  opacity: 0.5;
}
.value {
  width: 68px;
  flex: none;
  text-align: right;
}
</style>
