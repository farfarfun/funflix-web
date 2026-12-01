<script setup lang="ts">
import { RefreshOutline, ShieldCheckmarkOutline } from '@vicons/ionicons5'
import { useMessage } from 'naive-ui'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'

import { api } from '@/api/client'
import type { Provider, ProviderLimiterStatus } from '@/api/types'
import OperationBar from '@/components/OperationBar.vue'
import { notifyJobsChanged } from '@/composables/useJobsSignal'
import { useOperationQueue } from '@/composables/useOperationQueue'
import { PROVIDER_COLOR, PROVIDER_LABEL } from '@/utils/display'

const message = useMessage()
const breakdown = ref<Record<string, Record<string, number>>>({})
const checkableProviders = ref(new Set<Provider>())
const limiterStatus = ref<Record<string, ProviderLimiterStatus>>({})
const capability = ref<'checkable' | 'unsupported' | null>(null)
const loading = ref(false)
const error = ref<string | null>(null)
const unmounted = ref(false)

interface ProviderRow {
  provider: Provider
  label: string
  total: number
  valid: number
  unchecked: number
  invalid: number
  other: number
  validRate: number | null
  checkable: boolean
  limiter: ProviderLimiterStatus | null
}

const rows = computed<ProviderRow[]>(() => {
  return Object.entries(breakdown.value)
    .map(([key, buckets]) => {
      const provider = key as Provider
      const concluded = (buckets.valid ?? 0) + (buckets.invalid ?? 0)
      return {
        provider,
        label: PROVIDER_LABEL[provider] ?? key,
        total: buckets.total ?? 0,
        valid: buckets.valid ?? 0,
        unchecked: buckets.unchecked ?? 0,
        invalid: buckets.invalid ?? 0,
        other: buckets.other ?? 0,
        validRate: concluded > 0 ? Math.round(((buckets.valid ?? 0) / concluded) * 100) : null,
        checkable: checkableProviders.value.has(provider),
        limiter: limiterStatus.value[provider] ?? null,
      }
    })
    .sort((a, b) => b.total - a.total)
})

const filteredRows = computed(() => {
  if (capability.value === null) return rows.value
  const checkable = capability.value === 'checkable'
  return rows.value.filter((row) => row.checkable === checkable)
})

let refreshToken = 0
let refreshController: AbortController | null = null

async function refresh(forceRefresh = false): Promise<void> {
  const token = ++refreshToken
  refreshController?.abort()
  const controller = new AbortController()
  refreshController = controller
  loading.value = true
  error.value = null
  try {
    // 走轻量化单查询接口 /stats/providers，并同步拉取实时限流/熔断状态
    const [nextBreakdown, checkable, statusMap] = await Promise.all([
      api.getProviderStats(forceRefresh, controller.signal),
      api.checkableProviders(),
      api.providerLimiterStatus(controller.signal).catch(() => ({})),
    ])
    if (token !== refreshToken) return
    breakdown.value = nextBreakdown
    checkableProviders.value = new Set(checkable)
    limiterStatus.value = statusMap
  } catch (e) {
    if (token !== refreshToken || (e instanceof DOMException && e.name === 'AbortError')) return
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    if (token === refreshToken) loading.value = false
  }
}

const selectedProviders = ref<Provider[]>([])
const selectedProviderSet = computed(() => new Set(selectedProviders.value))
const selectedRows = computed(() =>
  rows.value.filter((row) => row.checkable && selectedProviderSet.value.has(row.provider)),
)
const selectableRows = computed(() => filteredRows.value.filter((row) => row.checkable))
const allSelected = computed(
  () =>
    selectableRows.value.length > 0 &&
    selectableRows.value.every((row) => selectedProviderSet.value.has(row.provider)),
)
const partlySelected = computed(
  () =>
    !allSelected.value &&
    selectableRows.value.some((row) => selectedProviderSet.value.has(row.provider)),
)

function toggleSelected(provider: Provider, checked: boolean): void {
  const selected = new Set(selectedProviders.value)
  if (checked) selected.add(provider)
  else selected.delete(provider)
  selectedProviders.value = [...selected]
}

function toggleAll(checked: boolean): void {
  const selected = new Set(selectedProviders.value)
  for (const row of selectableRows.value) {
    if (checked) selected.add(row.provider)
    else selected.delete(row.provider)
  }
  selectedProviders.value = [...selected]
}

watch(capability, () => {
  selectedProviders.value = []
})

async function waitForJob(jobId: string): Promise<string | undefined> {
  for (;;) {
    if (unmounted.value) return undefined
    const job = await api.getJob(jobId)
    if (job.status === 'succeeded') return job.summary ?? undefined
    if (job.status === 'failed') throw new Error(job.error ?? '校验失败')
    await new Promise((resolve) => setTimeout(resolve, 1500))
  }
}

let refreshTimer: ReturnType<typeof setTimeout> | undefined
const {
  queuedCount: queuedOperations,
  runningCount: runningOperations,
  hasPending,
  enqueue,
  cancelQueued,
  dispose: disposeQueue,
} = useOperationQueue({
  onSuccess: (task, detail) => {
    message.success(`${task.targetLabel}：${detail ?? '校验完成'}`)
  },
  onError: (task, err) => {
    message.error(
      `${task.targetLabel}：校验失败，${err instanceof Error ? err.message : String(err)}`,
    )
  },
  onSettled: (_task, ok) => {
    if (ok && !unmounted.value) {
      clearTimeout(refreshTimer)
      refreshTimer = setTimeout(() => void refresh(true), 350)
    }
  },
})

function queueVerify(row: ProviderRow): boolean {
  if (!row.checkable) return false
  return enqueue({
    key: row.provider,
    targetKey: row.provider,
    label: '校验',
    targetLabel: row.label,
    run: async () => {
      const job = await api.submitVerifyJob(row.provider)
      notifyJobsChanged()
      return waitForJob(job.id)
    },
  })
}

function queueSelected(): void {
  let added = 0
  for (const row of selectedRows.value) added += Number(queueVerify(row))
  message.info(added > 0 ? `已加入 ${added} 个校验操作` : '所选网盘已在队列中')
}

function handleCancelQueued(): void {
  const count = cancelQueued()
  message.info(`已取消 ${count} 个等待操作`)
}

onMounted(() => void refresh(false))
onUnmounted(() => {
  unmounted.value = true
  refreshToken += 1
  refreshController?.abort()
  disposeQueue()
  clearTimeout(refreshTimer)
})
</script>

<template>
  <div class="page">
    <n-space align="center" justify="space-between" class="head">
      <n-space align="center" :size="8">
        <n-icon size="22" color="#18a058"><ShieldCheckmarkOutline /></n-icon>
        <n-h2 class="title">网盘管理</n-h2>
      </n-space>
      <n-button size="small" :loading="loading" @click="refresh(true)">
        <template #icon><n-icon><RefreshOutline /></n-icon></template>
        刷新
      </n-button>
    </n-space>

    <n-card size="small" class="mb">
      <n-space align="center" :size="12" wrap>
        <n-select
          v-model:value="capability"
          :options="[
            { label: '支持校验', value: 'checkable' },
            { label: '不支持校验', value: 'unsupported' },
          ]"
          clearable
          placeholder="全部校验能力"
          style="width: 160px"
        />
        <n-text depth="3" class="number">共 {{ filteredRows.length }} 个网盘</n-text>
      </n-space>
    </n-card>

    <n-alert v-if="error" type="error" class="mb">{{ error }}</n-alert>

    <OperationBar
      :selected-count="selectedRows.length"
      :running-count="runningOperations"
      :queued-count="queuedOperations"
      cancel-label="取消所有等待中的校验"
      @cancel="handleCancelQueued"
    >
      <template #actions>
        <n-button size="tiny" @click="queueSelected">校验</n-button>
      </template>
    </OperationBar>

    <n-spin :show="loading" class="table-scroll">
      <n-empty
        v-if="!loading && filteredRows.length === 0"
        description="没有符合条件的网盘资源"
        class="empty"
      />
      <n-table v-else :single-line="false" size="small" class="provider-table">
        <thead>
          <tr>
            <th class="select-cell">
              <n-checkbox
                :checked="allSelected"
                :indeterminate="partlySelected"
                :disabled="selectableRows.length === 0"
                aria-label="选择所有支持校验的网盘"
                @update:checked="toggleAll"
              />
            </th>
            <th>网盘</th>
            <th>资源总量</th>
            <th>有效</th>
            <th>未校验</th>
            <th>失效</th>
            <th>其他</th>
            <th>有效率</th>
            <th>校验能力</th>
            <th>限流 / 熔断</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in filteredRows"
            :key="row.provider"
            :class="{
              'row-selected': selectedProviderSet.has(row.provider),
              'row-unsupported': !row.checkable,
            }"
          >
            <td class="select-cell">
              <n-checkbox
                :checked="selectedProviderSet.has(row.provider)"
                :disabled="!row.checkable"
                :aria-label="`选择 ${row.label}`"
                @update:checked="(checked: boolean) => toggleSelected(row.provider, checked)"
              />
            </td>
            <td>
              <span class="provider-name">
                <span
                  class="provider-dot"
                  :style="{ background: row.checkable ? PROVIDER_COLOR[row.provider] : '#9095a3' }"
                />
                {{ row.label }}
              </span>
            </td>
            <td class="number">{{ row.total.toLocaleString('zh-CN') }}</td>
            <td class="number status-valid">{{ row.valid.toLocaleString('zh-CN') }}</td>
            <td class="number">{{ row.unchecked.toLocaleString('zh-CN') }}</td>
            <td class="number status-invalid">{{ row.invalid.toLocaleString('zh-CN') }}</td>
            <td class="number">{{ row.other.toLocaleString('zh-CN') }}</td>
            <td class="number">{{ row.validRate === null ? '—' : `${row.validRate}%` }}</td>
            <td>
              <n-tag size="small" :type="row.checkable ? 'success' : 'default'">
                {{ row.checkable ? '支持' : '不支持' }}
              </n-tag>
            </td>
            <td>
              <template v-if="row.checkable && row.limiter">
                <n-tag v-if="row.limiter.circuit_remaining > 0" size="small" type="error" :bordered="false">
                  熔断 {{ Math.ceil(row.limiter.circuit_remaining) }}s
                </n-tag>
                <n-tooltip v-else-if="row.limiter.factor > 1.05">
                  <template #trigger>
                    <n-tag size="small" type="warning" :bordered="false">
                      降速 {{ row.limiter.factor.toFixed(1) }}×
                    </n-tag>
                  </template>
                  当前间隔 {{ row.limiter.current_interval }}s（基准 {{ row.limiter.base_interval }}s）
                </n-tooltip>
                <n-tag v-else size="small" type="success" :bordered="false">正常</n-tag>
              </template>
              <n-text v-else depth="3">—</n-text>
            </td>
            <td>
              <n-tooltip :disabled="row.checkable">
                <template #trigger>
                  <span>
                    <n-button
                      size="tiny"
                      :disabled="!row.checkable"
                      :loading="hasPending(row.provider)"
                      :aria-label="`校验 ${row.label}`"
                      @click="queueVerify(row)"
                    >
                      校验
                    </n-button>
                  </span>
                </template>
                暂不支持校验
              </n-tooltip>
            </td>
          </tr>
        </tbody>
      </n-table>
    </n-spin>
  </div>
</template>

<style scoped>
.head {
  margin-bottom: 16px;
}
.title {
  margin: 0;
}
.mb {
  margin-bottom: 16px;
}
.empty {
  padding: 48px 0;
}
.provider-table {
  min-width: 900px;
}
:deep(tbody tr:nth-child(even)) {
  background: var(--surface-2);
}
:deep(tbody tr.row-selected) {
  background: var(--accent-soft);
}
:deep(tbody tr.row-unsupported .provider-name) {
  color: #9095a3;
}
.select-cell {
  width: 44px;
  text-align: center;
}
.provider-name {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  white-space: nowrap;
  font-weight: 600;
}
.provider-dot {
  width: 8px;
  height: 8px;
  flex: none;
  border-radius: 50%;
}
.number {
  font-variant-numeric: tabular-nums;
}
.status-valid {
  color: #18a058;
}
.status-invalid {
  color: #d03050;
}
</style>
