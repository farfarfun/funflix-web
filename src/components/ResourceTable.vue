<script setup lang="ts">
import { useMessage } from 'naive-ui'
import { computed, ref, watch } from 'vue'

import type { Provider, Quality, Resource } from '@/api/types'
import {
  CHECK_STATUS_LABEL,
  CHECK_STATUS_TYPE,
  formatSize,
  fromNow,
  PROVIDER_COLOR,
  PROVIDER_LABEL,
  QUALITY_LABEL,
  safeHref,
} from '@/utils/display'

const props = defineProps<{
  resources: Resource[]
  loading?: boolean
  inspectable?: boolean
  recheckingIds?: Set<string>
  preferredProvider?: Provider | null
}>()

const emit = defineEmits<{
  inspect: [resource: Resource]
  recheck: [resource: Resource]
  copy: [resource: Resource]
}>()

const message = useMessage()

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text)
    message.success(`${what}已复制`)
  } catch {
    message.warning('当前环境不允许自动复制，请手动选中链接')
  }
}

function copyWithPasscode(r: Resource) {
  const payload = r.passcode ? `${r.url} 提取码：${r.passcode}` : r.url
  emit('copy', r)
  void copy(payload, r.passcode ? '链接与提取码' : '链接')
}

const validOnly = ref(false)
const selectedProvider = ref<Provider | null>(null)

type SortKey = 'quality' | 'size' | null
const sortKey = ref<SortKey>(null)
const sortDir = ref<'asc' | 'desc'>('desc')

const QUALITY_RANK: Record<Quality, number> = { '4k': 4, '1080p': 3, '720p': 2, sd: 1, unknown: 0 }

/** 统计当前资源列表中各网盘的数量，超过 1 个网盘时展示网盘快捷筛选胶囊。 */
const providerCounts = computed(() => {
  const counts = new Map<Provider, number>()
  for (const r of props.resources) {
    counts.set(r.provider, (counts.get(r.provider) ?? 0) + 1)
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])
})

watch(
  () => props.resources,
  () => {
    if (
      selectedProvider.value &&
      !props.resources.some((r) => r.provider === selectedProvider.value)
    ) {
      selectedProvider.value = null
    }
  },
)

function toggleSort(key: Exclude<SortKey, null>) {
  if (sortKey.value === key) {
    sortDir.value = sortDir.value === 'desc' ? 'asc' : 'desc'
  } else {
    sortKey.value = key
    sortDir.value = 'desc'
  }
}

function sortArrow(key: Exclude<SortKey, null>): string {
  if (sortKey.value !== key) return ''
  return sortDir.value === 'desc' ? ' ↓' : ' ↑'
}

const displayResources = computed(() => {
  let list = props.resources
  if (validOnly.value) list = list.filter((r) => r.check_status === 'valid')
  if (selectedProvider.value) list = list.filter((r) => r.provider === selectedProvider.value)
  if (sortKey.value) {
    const key = sortKey.value
    const dir = sortDir.value === 'desc' ? -1 : 1
    list = [...list].sort((a, b) => {
      const av = key === 'quality' ? QUALITY_RANK[a.quality] : (a.size_bytes ?? -1)
      const bv = key === 'quality' ? QUALITY_RANK[b.quality] : (b.size_bytes ?? -1)
      return (av - bv) * dir
    })
  } else if (props.preferredProvider) {
    // 默认排序下将用户偏好网盘的可用资源自然置顶，不打乱原有有效/无效分组
    const pref = props.preferredProvider
    list = [...list].sort((a, b) => {
      const aValid = a.check_status === 'valid' ? 1 : 0
      const bValid = b.check_status === 'valid' ? 1 : 0
      if (aValid !== bValid) return bValid - aValid
      const aPref = a.provider === pref ? 1 : 0
      const bPref = b.provider === pref ? 1 : 0
      if (aPref !== bPref) return bPref - aPref
      return QUALITY_RANK[b.quality] - QUALITY_RANK[a.quality]
    })
  }
  return list
})
const validDisplayResources = computed(() =>
  displayResources.value.filter((r) => r.check_status === 'valid'),
)

function copyAllValid() {
  const lines = validDisplayResources.value.map((r) => {
    const code = r.passcode ? ` 提取码：${r.passcode}` : ''
    return `[${PROVIDER_LABEL[r.provider]}] ${r.url}${code}`
  })
  if (lines.length === 0) return
  void copy(lines.join('\n'), `全部 ${lines.length} 条有效链接`)
}
</script>

<template>
  <div>
    <div v-if="resources.length > 0" class="toolbar-wrap">
      <div v-if="providerCounts.length > 1" class="provider-chips" role="group" aria-label="按网盘筛选">
        <button
          type="button"
          class="chip"
          :class="{ active: selectedProvider === null }"
          :aria-pressed="selectedProvider === null"
          @click="selectedProvider = null"
        >
          全部网盘 ({{ resources.length }})
        </button>
        <button
          v-for="[prov, cnt] in providerCounts"
          :key="prov"
          type="button"
          class="chip"
          :class="{ active: selectedProvider === prov }"
          :aria-pressed="selectedProvider === prov"
          @click="selectedProvider = selectedProvider === prov ? null : prov"
        >
          <span class="dot" :style="{ background: PROVIDER_COLOR[prov] }" />
          {{ PROVIDER_LABEL[prov] }} ({{ cnt }})
        </button>
      </div>

      <n-space align="center" :size="12" class="toolbar" :wrap="true">
        <n-checkbox v-model:checked="validOnly">只看有效</n-checkbox>
        <div class="sort-group">
          <button
            type="button"
            class="chip"
            :class="{ active: sortKey === 'quality' }"
            :aria-pressed="sortKey === 'quality'"
            @click="toggleSort('quality')"
          >
            画质{{ sortArrow('quality') }}
          </button>
          <button
            type="button"
            class="chip"
            :class="{ active: sortKey === 'size' }"
            :aria-pressed="sortKey === 'size'"
            @click="toggleSort('size')"
          >
            大小{{ sortArrow('size') }}
          </button>
        </div>
        <n-button
          v-if="validDisplayResources.length >= 2"
          size="tiny"
          secondary
          type="primary"
          @click="copyAllValid"
        >
          复制全部有效 ({{ validDisplayResources.length }})
        </n-button>
        <n-text depth="3" class="counter">
          {{ displayResources.length }} / {{ resources.length }} 条
        </n-text>
      </n-space>
    </div>

    <n-spin :show="loading">
      <n-empty v-if="resources.length === 0" description="暂无网盘资源" style="padding: 32px 0" />
      <n-empty
        v-else-if="displayResources.length === 0"
        description="没有满足条件的资源"
        style="padding: 32px 0"
      />
      <div v-else class="res-list">
        <div
          v-for="r in displayResources"
          :key="r.id"
          class="res-row"
          :class="{
            'res-valid': r.check_status === 'valid',
            'res-invalid': r.check_status === 'invalid',
          }"
        >
          <div class="res-provider">
            <span class="dot" :style="{ background: PROVIDER_COLOR[r.provider] }" />
            {{ PROVIDER_LABEL[r.provider] }}
          </div>

          <div class="res-main">
            <n-space :size="8" align="center" :wrap="true">
              <n-button
                v-if="safeHref(r.url)"
                text
                tag="a"
                :href="safeHref(r.url)"
                target="_blank"
                rel="noopener noreferrer"
              >
                打开
              </n-button>
              <n-button v-else text disabled>打开</n-button>
              <n-button text type="primary" @click="copyWithPasscode(r)">
                {{ r.passcode ? '复制链接+码' : '复制链接' }}
              </n-button>
              <n-button v-if="r.passcode" text size="tiny" @click="copy(r.passcode!, '提取码')">
                提取码 {{ r.passcode }}
              </n-button>
            </n-space>
            <div v-if="r.title_raw || r.sharer_name" class="res-sub">
              <n-text v-if="r.title_raw" depth="3" class="raw-title" :title="r.title_raw">
                {{ r.title_raw }}
              </n-text>
              <span v-if="r.sharer_name" class="sharer-pill" :title="`分享者：${r.sharer_name}`">
                @{{ r.sharer_name }}
              </span>
            </div>
          </div>

          <div class="res-meta">
            <n-tag size="small" :bordered="false">{{ QUALITY_LABEL[r.quality] }}</n-tag>
            <span v-if="r.episode_info" class="meta-item">{{ r.episode_info }}</span>
            <span class="meta-item">{{ formatSize(r.size_bytes) }}</span>
            <n-tag size="small" :bordered="false" :type="CHECK_STATUS_TYPE[r.check_status]">
              {{ CHECK_STATUS_LABEL[r.check_status] }}
            </n-tag>
            <n-tooltip>
              <template #trigger>
                <span class="meta-item">{{ fromNow(r.last_seen_at) }}</span>
              </template>
              被 {{ r.seen_count }} 条分享提到过
            </n-tooltip>
            <template v-if="inspectable">
              <n-button size="tiny" quaternary @click="emit('inspect', r)">历史</n-button>
              <n-button
                size="tiny"
                secondary
                :loading="recheckingIds?.has(r.id)"
                @click="emit('recheck', r)"
              >
                复查
              </n-button>
            </template>
          </div>
        </div>
      </div>
    </n-spin>
  </div>
</template>

<style scoped>
.toolbar-wrap {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-bottom: 12px;
}
.provider-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.sort-group {
  display: flex;
  gap: 6px;
}
.counter {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.chip {
  appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: 1px solid var(--border-subtle);
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 12px;
  padding: 3px 10px;
  border-radius: 999px;
  cursor: pointer;
  opacity: 0.78;
  font-variant-numeric: tabular-nums;
  transition:
    opacity 0.15s var(--ease),
    color 0.15s var(--ease),
    border-color 0.15s var(--ease),
    background 0.15s var(--ease);
}
.chip:hover {
  opacity: 1;
  border-color: var(--border-hover);
}
.chip.active {
  opacity: 1;
  color: var(--focus-ring);
  background: var(--accent-soft);
  border-color: var(--focus-ring);
}
.res-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.res-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
  padding: 10px 14px;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  border: 1px solid var(--border-subtle);
  transition: background 0.15s var(--ease), border-color 0.15s var(--ease);
}
.res-row:hover {
  border-color: var(--border-hover);
  background: var(--accent-soft);
}
.res-valid {
  box-shadow: inset 3px 0 0 #18a058;
}
.res-invalid {
  opacity: 0.56;
}
.res-invalid:hover {
  opacity: 0.85;
}
.res-provider {
  flex: none;
  width: 88px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
}
.dot {
  flex: none;
  width: 7px;
  height: 7px;
  border-radius: 50%;
}
.res-main {
  flex: 1 1 260px;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.res-sub {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.raw-title {
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}
.sharer-pill {
  flex: none;
  font-size: 11px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--surface-1);
  border: 1px solid var(--border-subtle);
  opacity: 0.72;
  max-width: 120px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.res-meta {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  opacity: 0.85;
  font-variant-numeric: tabular-nums;
}
.meta-item {
  white-space: nowrap;
}

@media (pointer: coarse) {
  .chip {
    min-height: 44px;
  }
}
</style>
