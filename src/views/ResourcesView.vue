<script setup lang="ts">
import { CloudDownloadOutline, RefreshOutline } from '@vicons/ionicons5'
import { useMessage } from 'naive-ui'
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { api } from '@/api/client'
import type { CheckStatus, Provider, Quality, Resource, ResourceDetail } from '@/api/types'
import ResourceTable from '@/components/ResourceTable.vue'
import { usePagedList } from '@/composables/usePagedList'
import {
  CHECK_STATUS_LABEL,
  CHECK_STATUS_TYPE,
  formatSize,
  formatTime,
  fromNow,
  PROVIDER_LABEL,
  QUALITY_LABEL,
  toOptions,
} from '@/utils/display'

const route = useRoute()
const router = useRouter()
const message = useMessage()

const QUALITY_OPTIONS: { label: string; value: Quality }[] = (
  ['4k', '1080p', '720p', 'sd', 'unknown'] as Quality[]
).map((value) => ({ label: QUALITY_LABEL[value], value }))

const provider = ref<Provider | null>(
  typeof route.query.provider === 'string' && route.query.provider in PROVIDER_LABEL
    ? (route.query.provider as Provider)
    : null,
)
const checkStatus = ref<CheckStatus | null>(
  typeof route.query.check_status === 'string' && route.query.check_status in CHECK_STATUS_LABEL
    ? (route.query.check_status as CheckStatus)
    : null,
)
const quality = ref<Quality | null>(
  typeof route.query.quality === 'string' && route.query.quality in QUALITY_LABEL
    ? (route.query.quality as Quality)
    : null,
)
const keyword = ref(typeof route.query.q === 'string' ? route.query.q : '')
const orphanOnly = ref(route.query.orphan_only === '1')

const { items, total, page, size, loading, error, refresh, goto, reload, setSize } = usePagedList(
  (p, s, signal) =>
    api.listResources(
      {
        provider: provider.value,
        check_status: checkStatus.value,
        quality: quality.value,
        q: keyword.value.trim() || null,
        orphan_only: orphanOnly.value || null,
        page: p,
        size: s,
      },
      signal,
    ),
  30,
)

function syncUrl() {
  const q: Record<string, string> = {}
  if (provider.value) q.provider = provider.value
  if (checkStatus.value) q.check_status = checkStatus.value
  if (quality.value) q.quality = quality.value
  if (keyword.value.trim()) q.q = keyword.value.trim()
  if (orphanOnly.value) q.orphan_only = '1'
  void router.replace({ query: q })
}

let kwTimer: ReturnType<typeof setTimeout> | undefined
watch([provider, checkStatus, quality, orphanOnly], () => {
  syncUrl()
  reload()
})
watch(keyword, () => {
  clearTimeout(kwTimer)
  kwTimer = setTimeout(() => {
    syncUrl()
    reload()
  }, 300)
})
onMounted(() => void refresh())
onUnmounted(() => clearTimeout(kwTimer))

// --- 校验历史抽屉与单条立即复查 ---
const showDrawer = ref(false)
const detailLoading = ref(false)
const detailError = ref<string | null>(null)
const detail = ref<ResourceDetail | null>(null)
const recheckingIds = ref(new Set<string>())
let inspectToken = 0

async function inspectResource(resource: Resource) {
  const token = ++inspectToken
  showDrawer.value = true
  detailLoading.value = true
  detailError.value = null
  detail.value = null
  try {
    const data = await api.getResource(resource.id)
    if (token !== inspectToken) return
    detail.value = data
  } catch (e) {
    if (token !== inspectToken) return
    detailError.value = e instanceof Error ? e.message : String(e)
  } finally {
    if (token === inspectToken) detailLoading.value = false
  }
}

async function recheckResource(resource: Resource) {
  if (recheckingIds.value.has(resource.id)) return
  recheckingIds.value = new Set(recheckingIds.value).add(resource.id)
  try {
    const updated = await api.recheckResource(resource.id)
    if (detail.value?.id === updated.id) detail.value = updated
    message.success(`复查完成：${CHECK_STATUS_LABEL[updated.check_status]}`)
    void refresh()
  } catch (e) {
    message.error(e instanceof Error ? e.message : '复查失败')
  } finally {
    const next = new Set(recheckingIds.value)
    next.delete(resource.id)
    recheckingIds.value = next
  }
}
</script>

<template>
  <div class="page">
    <n-space align="center" :size="8" class="title">
      <n-icon size="22" color="#18a058"><CloudDownloadOutline /></n-icon>
      <n-h2 class="title-text">网盘资源</n-h2>
    </n-space>

    <n-card size="small">
      <n-space align="center" :size="12" wrap>
        <n-select
          v-model:value="provider"
          :options="toOptions(PROVIDER_LABEL)"
          clearable
          placeholder="全部网盘"
          style="width: 140px"
        />
        <n-select
          v-model:value="checkStatus"
          :options="toOptions(CHECK_STATUS_LABEL)"
          clearable
          placeholder="全部校验状态"
          style="width: 155px"
        />
        <n-select
          v-model:value="quality"
          :options="QUALITY_OPTIONS"
          clearable
          placeholder="全部画质"
          style="width: 118px"
        />
        <n-input
          v-model:value="keyword"
          clearable
          placeholder="搜索链接或原始标题"
          style="width: 210px"
        />
        <n-checkbox v-model:checked="orphanOnly">仅看未归属</n-checkbox>
        <n-button size="small" :loading="loading" @click="refresh">
          <template #icon><n-icon><RefreshOutline /></n-icon></template>
          刷新
        </n-button>
        <n-text depth="3" class="num">共 {{ total.toLocaleString('zh-CN') }} 条</n-text>
      </n-space>
    </n-card>

    <n-alert v-if="error" type="error" class="mt">{{ error }}</n-alert>

    <div class="mt">
      <ResourceTable
        inspectable
        :resources="items"
        :loading="loading"
        :rechecking-ids="recheckingIds"
        @inspect="inspectResource"
        @recheck="recheckResource"
      />
    </div>

    <n-pagination
      v-if="total > size"
      class="pager"
      :page="page"
      :page-size="size"
      :item-count="total"
      show-quick-jumper
      show-size-picker
      :page-sizes="[15, 30, 60, 100]"
      @update:page="goto"
      @update:page-size="setSize"
    />

    <n-drawer v-model:show="showDrawer" placement="right" :width="460">
      <n-drawer-content closable :native-scrollbar="false">
        <template #header>
          <n-space align="center" justify="space-between" style="width: 100%">
            <span>资源校验历史</span>
            <n-button
              v-if="detail"
              size="tiny"
              type="primary"
              secondary
              :loading="recheckingIds.has(detail.id)"
              @click="recheckResource(detail)"
            >
              立即复查
            </n-button>
          </n-space>
        </template>

        <n-spin :show="detailLoading">
          <n-alert v-if="detailError" type="error">{{ detailError }}</n-alert>
          <template v-else-if="detail">
            <n-descriptions bordered size="small" :column="1" label-placement="left" class="mb">
              <n-descriptions-item label="网盘">
                {{ PROVIDER_LABEL[detail.provider] }}
              </n-descriptions-item>
              <n-descriptions-item label="当前状态">
                <n-tag size="small" :bordered="false" :type="CHECK_STATUS_TYPE[detail.check_status]">
                  {{ CHECK_STATUS_LABEL[detail.check_status] }}
                </n-tag>
              </n-descriptions-item>
              <n-descriptions-item label="大小">
                {{ formatSize(detail.size_bytes) }}
              </n-descriptions-item>
              <n-descriptions-item label="链接">
                <n-button
                  text
                  tag="a"
                  :href="detail.url"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {{ detail.url }}
                </n-button>
              </n-descriptions-item>
            </n-descriptions>

            <h4 class="sub-heading">最近校验记录（{{ detail.recent_checks.length }} 条）</h4>
            <n-empty
              v-if="detail.recent_checks.length === 0"
              description="暂无历史校验记录"
              style="padding: 28px 0"
            />
            <div v-else class="check-list">
              <div v-for="c in detail.recent_checks" :key="c.id" class="check-row">
                <div class="check-head">
                  <n-space align="center" :size="6">
                    <n-tag size="small" :bordered="false" :type="CHECK_STATUS_TYPE[c.status]">
                      {{ CHECK_STATUS_LABEL[c.status] }}
                    </n-tag>
                    <n-text v-if="c.http_code" code style="font-size: 11px">
                      HTTP {{ c.http_code }}
                    </n-text>
                    <span v-if="c.latency_ms !== null" class="check-meta">{{ c.latency_ms }}ms</span>
                  </n-space>
                  <n-tooltip>
                    <template #trigger>
                      <span class="check-meta">{{ fromNow(c.checked_at) }}</span>
                    </template>
                    {{ formatTime(c.checked_at) }}
                  </n-tooltip>
                </div>
                <div v-if="c.probe || c.detail" class="check-detail">
                  <span v-if="c.probe" class="probe-name">{{ c.probe }}</span>
                  <span v-if="c.detail">{{ c.detail }}</span>
                </div>
              </div>
            </div>
          </template>
        </n-spin>
      </n-drawer-content>
    </n-drawer>
  </div>
</template>

<style scoped>
.title {
  margin: 0 0 16px;
}
.title-text {
  margin: 0;
}
.num {
  font-variant-numeric: tabular-nums;
}
.mt {
  margin-top: 16px;
}
.mb {
  margin-bottom: 16px;
}
.pager {
  margin-top: 20px;
  justify-content: center;
}
.sub-heading {
  margin: 0 0 10px;
  font-size: 13px;
  opacity: 0.8;
}
.check-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.check-row {
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  border: 1px solid var(--border-subtle);
}
.check-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.check-meta {
  font-size: 11.5px;
  opacity: 0.65;
  font-variant-numeric: tabular-nums;
}
.check-detail {
  margin-top: 6px;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 12px;
  opacity: 0.78;
  word-break: break-word;
}
.probe-name {
  opacity: 0.65;
}
</style>
