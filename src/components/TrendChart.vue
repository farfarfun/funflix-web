<script setup lang="ts">
import { computed, ref } from 'vue'

import type { DailyTrendPoint } from '@/api/types'

const props = defineProps<{
  points: DailyTrendPoint[]
}>()

type MetricKey = 'resources_created' | 'raw_created' | 'checks_total'

const METRICS: { key: MetricKey; label: string; color: string; subLabel?: string }[] = [
  { key: 'resources_created', label: '新增资源', color: '#6d5ef8' },
  { key: 'raw_created', label: '采集文本', color: '#f0a020' },
  { key: 'checks_total', label: '校验吞吐', color: '#18a058', subLabel: '有效' },
]

const activeMetric = ref<MetricKey>('resources_created')
const hoveredIndex = ref<number | null>(null)

const activeMeta = computed(() => METRICS.find((m) => m.key === activeMetric.value) ?? METRICS[0]!)

const maxVal = computed(() => {
  let max = 0
  for (const p of props.points) {
    const v = p[activeMetric.value]
    if (v > max) max = v
  }
  return Math.max(max, 1)
})

const totalInSpan = computed(() =>
  props.points.reduce((sum, p) => sum + p[activeMetric.value], 0),
)

const hoveredPoint = computed(() =>
  hoveredIndex.value !== null ? (props.points[hoveredIndex.value] ?? null) : null,
)

const VIEW_W = 560
const VIEW_H = 144
const PAD_X = 20
const PAD_TOP = 16
const PAD_BOTTOM = 24
const PLOT_H = VIEW_H - PAD_TOP - PAD_BOTTOM

const chartBars = computed(() => {
  const n = props.points.length
  if (n === 0) return []
  const step = (VIEW_W - PAD_X * 2) / n
  const barW = Math.min(34, step * 0.56)
  return props.points.map((p, idx) => {
    const val = p[activeMetric.value]
    const h = Math.max(val > 0 ? 4 : 2, (val / maxVal.value) * PLOT_H)
    const x = PAD_X + idx * step + (step - barW) / 2
    const y = PAD_TOP + PLOT_H - h
    const validH =
      activeMetric.value === 'checks_total' && p.checks_valid > 0
        ? Math.max(3, (p.checks_valid / maxVal.value) * PLOT_H)
        : 0
    return {
      idx,
      date: p.date,
      shortDate: p.date.slice(5),
      val,
      validVal: p.checks_valid,
      x,
      y,
      w: barW,
      h,
      validY: PAD_TOP + PLOT_H - validH,
      validH,
      cx: x + barW / 2,
    }
  })
})

const linePath = computed(() => {
  const bars = chartBars.value
  if (bars.length < 2) return ''
  return bars.map((b, i) => `${i === 0 ? 'M' : 'L'} ${b.cx.toFixed(1)} ${b.y.toFixed(1)}`).join(' ')
})
</script>

<template>
  <div class="trend-wrap">
    <div class="trend-head">
      <div class="metric-tabs" role="tablist" aria-label="趋势指标">
        <button
          v-for="m in METRICS"
          :key="m.key"
          type="button"
          role="tab"
          class="metric-tab"
          :class="{ active: activeMetric === m.key }"
          :aria-selected="activeMetric === m.key"
          @click="activeMetric = m.key"
        >
          <span class="dot" :style="{ background: m.color }" />
          {{ m.label }}
        </button>
      </div>
      <div class="trend-readout" aria-live="polite">
        <template v-if="hoveredPoint">
          <span class="readout-date">{{ hoveredPoint.date }}</span>
          <strong>{{ hoveredPoint[activeMetric].toLocaleString('zh-CN') }}</strong>
          <span v-if="activeMetric === 'checks_total'" class="readout-sub">
            （有效 {{ hoveredPoint.checks_valid.toLocaleString('zh-CN') }}）
          </span>
        </template>
        <template v-else>
          <span class="readout-date">近 {{ points.length }} 日合计</span>
          <strong>{{ totalInSpan.toLocaleString('zh-CN') }}</strong>
        </template>
      </div>
    </div>

    <svg
      v-if="points.length > 0"
      :viewBox="`0 0 ${VIEW_W} ${VIEW_H}`"
      class="trend-svg"
      role="img"
      :aria-label="`近 ${points.length} 日${activeMeta.label}趋势`"
      @mouseleave="hoveredIndex = null"
    >
      <line
        :x1="PAD_X"
        :x2="VIEW_W - PAD_X"
        :y1="PAD_TOP + PLOT_H"
        :y2="PAD_TOP + PLOT_H"
        class="axis-line"
      />
      <line
        :x1="PAD_X"
        :x2="VIEW_W - PAD_X"
        :y1="PAD_TOP + PLOT_H / 2"
        :y2="PAD_TOP + PLOT_H / 2"
        class="grid-line"
      />

      <g v-for="bar in chartBars" :key="bar.date" @mouseenter="hoveredIndex = bar.idx">
        <rect
          :x="bar.x - 8"
          :y="PAD_TOP"
          :width="bar.w + 16"
          :height="PLOT_H"
          fill="transparent"
          class="hit-area"
        />
        <rect
          :x="bar.x"
          :y="bar.y"
          :width="bar.w"
          :height="bar.h"
          rx="4"
          :fill="activeMeta.color"
          :opacity="hoveredIndex === null || hoveredIndex === bar.idx ? 0.28 : 0.14"
        />
        <rect
          v-if="bar.validH > 0"
          :x="bar.x"
          :y="bar.validY"
          :width="bar.w"
          :height="bar.validH"
          rx="4"
          :fill="activeMeta.color"
          :opacity="hoveredIndex === null || hoveredIndex === bar.idx ? 0.78 : 0.35"
        />
        <text :x="bar.cx" :y="VIEW_H - 6" text-anchor="middle" class="axis-label">
          {{ bar.shortDate }}
        </text>
      </g>

      <path
        v-if="linePath"
        :d="linePath"
        fill="none"
        :stroke="activeMeta.color"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
      <circle
        v-for="bar in chartBars"
        :key="`pt-${bar.date}`"
        :cx="bar.cx"
        :cy="bar.y"
        :r="hoveredIndex === bar.idx ? 4.5 : 3"
        :fill="activeMeta.color"
        class="pt-dot"
      />
    </svg>
  </div>
</template>

<style scoped>
.trend-wrap {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.trend-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.metric-tabs {
  display: inline-flex;
  gap: 6px;
  flex-wrap: wrap;
}
.metric-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--border-subtle);
  background: transparent;
  color: inherit;
  font-size: 12px;
  cursor: pointer;
  transition: background 0.15s var(--ease), border-color 0.15s var(--ease);
}
.metric-tab:hover {
  border-color: var(--border-hover);
}
.metric-tab.active {
  background: var(--surface-2);
  border-color: var(--border-hover);
  font-weight: 600;
}
.dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
}
.trend-readout {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.readout-date,
.readout-sub {
  font-size: 12px;
  opacity: 0.65;
}
.trend-svg {
  width: 100%;
  height: auto;
  max-height: 168px;
  display: block;
}
.axis-line {
  stroke: var(--border-subtle);
  stroke-width: 1;
}
.grid-line {
  stroke: var(--border-subtle);
  stroke-width: 1;
  stroke-dasharray: 3 4;
}
.axis-label {
  fill: currentColor;
  opacity: 0.55;
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
}
.hit-area {
  cursor: pointer;
}
.pt-dot {
  pointer-events: none;
  transition: r 0.12s var(--ease);
}
</style>
