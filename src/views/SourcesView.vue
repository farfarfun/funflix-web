<script setup lang="ts">
import {
  AddOutline,
  CloudUploadOutline,
  EllipsisHorizontalOutline,
  RefreshOutline,
} from '@vicons/ionicons5'
import type { DropdownOption } from 'naive-ui'
import { useDialog, useMessage } from 'naive-ui'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { api } from '@/api/client'
import type { Source, SourceType } from '@/api/types'
import OperationBar from '@/components/OperationBar.vue'
import { notifyJobsChanged } from '@/composables/useJobsSignal'
import { useOperationQueue } from '@/composables/useOperationQueue'
import { formatTime, fromNow, safeHref, shortId, SOURCE_TYPE_LABEL, toOptions } from '@/utils/display'

const route = useRoute()
const router = useRouter()
const message = useMessage()
const dialog = useDialog()

const sourceType = ref<SourceType | null>(null)
const enabledFilter = ref<'true' | 'false' | null>('true')
const failingOnly = ref(route.query.failing === '1')
const enabledOptions: { label: string; value: 'true' | 'false' }[] = [
  { label: '已启用', value: 'true' },
  { label: '已停用', value: 'false' },
]
const SOURCE_TYPE_OPTIONS = toOptions(SOURCE_TYPE_LABEL)

const sources = ref<Source[]>([])
const total = ref(0)
const failingCount = ref(0)
const page = ref(1)
const size = ref(20)
const loading = ref(false)
const error = ref<string | null>(null)

const SERVER_SORT_KEYS = new Set<string>([
  'source_type',
  'identifier',
  'total_collected',
  'last_fetched_at',
  'enabled',
])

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
    const serverSort =
      sortKey.value && SERVER_SORT_KEYS.has(sortKey.value) ? sortKey.value : 'latest'
    const data = await api.listSources(
      {
        source_type: sourceType.value,
        enabled: enabledFilter.value === null ? null : enabledFilter.value === 'true',
        failing_only: failingOnly.value ? true : undefined,
        sort: serverSort,
        order: sortKey.value && SERVER_SORT_KEYS.has(sortKey.value) ? sortOrder.value : 'desc',
        refresh: forceRefresh ? true : undefined,
        page: page.value,
        size: size.value,
      },
      controller.signal,
    )
    if (token !== refreshToken) return
    sources.value = data.items
    total.value = data.total
    failingCount.value =
      data.failing_count ?? data.items.filter((source) => source.consecutive_failures > 0).length
    const currentIds = new Set(data.items.map((source) => source.id))
    selectedIds.value = selectedIds.value.filter((id) => currentIds.has(id))
  } catch (e) {
    if (token !== refreshToken || (e instanceof DOMException && e.name === 'AbortError')) return
    error.value = e instanceof Error ? e.message : String(e)
    sources.value = []
  } finally {
    if (token === refreshToken) loading.value = false
  }
}

let refreshDebounce: ReturnType<typeof setTimeout> | undefined
function scheduleRefresh() {
  clearTimeout(refreshDebounce)
  refreshDebounce = setTimeout(() => void refresh(true), 350)
}

function goto(next: number): void {
  page.value = next
  selectedIds.value = []
  void refresh()
}

function reload(): void {
  page.value = 1
  selectedIds.value = []
  void refresh()
}

function setSize(next: number): void {
  size.value = next
  page.value = 1
  selectedIds.value = []
  void refresh()
}

watch([sourceType, enabledFilter], reload)
watch(failingOnly, (only) => {
  page.value = 1
  selectedIds.value = []
  const nextQuery = { ...route.query }
  if (only) nextQuery.failing = '1'
  else delete nextQuery.failing
  void router.replace({ query: nextQuery })
  void refresh()
})
watch(
  () => route.query.failing,
  (val) => {
    failingOnly.value = val === '1'
  },
)

type SortKey =
  | 'source_type'
  | 'identifier'
  | 'cursor'
  | 'total_collected'
  | 'raw_total'
  | 'raw_parsed'
  | 'resource_total'
  | 'last_fetched_at'
  | 'enabled'

const sortKey = ref<SortKey | null>(null)
const sortOrder = ref<'asc' | 'desc'>('asc')

function parsedPercent(s: Source): number {
  if (s.raw_total === 0) return 0
  return Math.round((s.raw_parsed / s.raw_total) * 100)
}

const SORT_ACCESSOR: Record<SortKey, (s: Source) => string | number> = {
  source_type: (s) => s.source_type,
  identifier: (s) => s.title || s.identifier,
  cursor: (s) => s.cursor_message_id ?? '',
  total_collected: (s) => s.total_collected,
  raw_total: (s) => s.raw_total,
  raw_parsed: (s) => parsedPercent(s),
  resource_total: (s) => s.resource_total,
  last_fetched_at: (s) => s.last_fetched_at ?? '',
  enabled: (s) => (s.enabled ? 1 : 0),
}

const COLUMNS: { key: SortKey; label: string; width: string }[] = [
  { key: 'source_type', label: '类型', width: '110px' },
  { key: 'identifier', label: '采集源', width: 'auto' },
  { key: 'cursor', label: '水位', width: '90px' },
  { key: 'total_collected', label: '已采', width: '80px' },
  { key: 'raw_total', label: '原始文本', width: '90px' },
  { key: 'raw_parsed', label: '已解析', width: '130px' },
  { key: 'resource_total', label: '解析出资源', width: '100px' },
  { key: 'last_fetched_at', label: '最近采集', width: '115px' },
  { key: 'enabled', label: '启用', width: '72px' },
]

function toggleSort(key: SortKey) {
  if (sortKey.value === key) {
    sortOrder.value = sortOrder.value === 'asc' ? 'desc' : 'asc'
  } else {
    sortKey.value = key
    sortOrder.value = 'asc'
  }
  if (SERVER_SORT_KEYS.has(key)) {
    page.value = 1
    selectedIds.value = []
    void refresh()
  }
}

const pagedItems = computed(() => {
  if (sortKey.value === null || SERVER_SORT_KEYS.has(sortKey.value)) return sources.value
  const accessor = SORT_ACCESSOR[sortKey.value]
  const dir = sortOrder.value === 'asc' ? 1 : -1
  return [...sources.value].sort((a, b) => {
    const av = accessor(a)
    const bv = accessor(b)
    if (av < bv) return -dir
    if (av > bv) return dir
    return 0
  })
})

// 删除或筛选导致总页数收缩时，自动回退到最后一页，避免停在空白页
watch([total, size], () => {
  const maxPage = Math.max(1, Math.ceil(total.value / size.value))
  if (page.value > maxPage) {
    page.value = maxPage
    void refresh()
  }
})

const selectedIds = ref<string[]>([])
const selectedIdSet = computed(() => new Set(selectedIds.value))
const selectedSources = computed(() =>
  sources.value.filter((source) => selectedIdSet.value.has(source.id)),
)
const allSelected = computed(
  () =>
    pagedItems.value.length > 0 &&
    pagedItems.value.every((source) => selectedIdSet.value.has(source.id)),
)
const partlySelected = computed(
  () => !allSelected.value && pagedItems.value.some((source) => selectedIdSet.value.has(source.id)),
)

function toggleSelected(id: string, checked: boolean): void {
  const ids = new Set(selectedIds.value)
  if (checked) ids.add(id)
  else ids.delete(id)
  selectedIds.value = [...ids]
}

function toggleAll(checked: boolean): void {
  const ids = new Set(selectedIds.value)
  for (const source of pagedItems.value) {
    if (checked) ids.add(source.id)
    else ids.delete(source.id)
  }
  selectedIds.value = [...ids]
}

// --- 新增 ---
const showCreate = ref(false)
const creating = ref(false)
const newUrl = ref('')
const supported = ref<string[]>([])

async function create() {
  const url = newUrl.value.trim()
  if (!url) {
    message.warning('请填写采集源地址')
    return
  }
  creating.value = true
  try {
    await api.createSource({ url })
    message.success('已登记')
    showCreate.value = false
    newUrl.value = ''
    void refresh()
  } catch (e) {
    message.error(e instanceof Error ? e.message : String(e))
  } finally {
    creating.value = false
  }
}

// --- 共用操作队列 + 异步 202 任务轮询 + 完成后自动刷新表格 ---
type OperationKind =
  | 'collect'
  | 'parse'
  | 'enable'
  | 'disable'
  | 'reset-cursor'
  | 'reset-parse'
  | 'delete'

const unmounted = ref(false)

async function waitForJob(jobId: string): Promise<string | undefined> {
  for (;;) {
    if (unmounted.value) return undefined
    const job = await api.getJob(jobId)
    if (job.status === 'succeeded') return job.summary ?? undefined
    if (job.status === 'failed') throw new Error(job.error ?? '任务执行失败')
    await new Promise((resolve) => setTimeout(resolve, 1200))
  }
}

const {
  queuedCount: queuedOperations,
  runningCount: runningOperations,
  hasPending: hasPendingKey,
  enqueue,
  cancelQueued,
  dispose: disposeQueue,
} = useOperationQueue({
  onSuccess: (task, detail) => {
    message.success(`${task.targetLabel}：${task.label}完成${detail ? `，${detail}` : ''}`)
  },
  onError: (task, err) => {
    message.error(
      `${task.targetLabel}：${task.label}失败，${err instanceof Error ? err.message : String(err)}`,
    )
  },
  onSettled: (_task, ok) => {
    if (ok && !unmounted.value) scheduleRefresh()
  },
})

function sourceLabel(source: Source): string {
  return source.title || source.identifier
}

function hasPending(source: Source, kind: OperationKind): boolean {
  return hasPendingKey(`${kind}:${source.id}`)
}

function enqueueSourceOp(
  source: Source,
  kind: OperationKind,
  label: string,
  run: () => Promise<string | undefined>,
): boolean {
  return enqueue({
    key: `${kind}:${source.id}`,
    targetKey: source.id,
    label,
    targetLabel: sourceLabel(source),
    run,
  })
}

function handleCancelQueued() {
  const count = cancelQueued()
  message.info(`已取消 ${count} 个等待操作`)
}

// --- 编辑配置 ---
const showEdit = ref(false)
const savingEdit = ref(false)
const editingSource = ref<Source | null>(null)
const editTitle = ref('')
const editInterval = ref<number | null>(900)
const editMaxPages = ref<number | null>(5)
const editCursor = ref('')

function openEdit(source: Source) {
  editingSource.value = source
  editTitle.value = source.title ?? ''
  editInterval.value = source.fetch_interval_seconds
  editMaxPages.value = source.max_pages_per_fetch
  editCursor.value = source.cursor_message_id ?? ''
  showEdit.value = true
}

async function saveEdit() {
  const source = editingSource.value
  if (!source) return
  savingEdit.value = true
  try {
    const payload: Record<string, unknown> = {
      title: editTitle.value.trim() || null,
      fetch_interval_seconds: editInterval.value ?? source.fetch_interval_seconds,
      max_pages_per_fetch: editMaxPages.value ?? source.max_pages_per_fetch,
      cursor_message_id: editCursor.value.trim() || null,
    }
    const updated = await api.updateSource(source.id, payload)
    sources.value = sources.value.map((item) => (item.id === updated.id ? updated : item))
    message.success('采集源配置已更新')
    showEdit.value = false
  } catch (e) {
    message.error(e instanceof Error ? e.message : String(e))
  } finally {
    savingEdit.value = false
  }
}

function queueCollect(source: Source): boolean {
  return enqueueSourceOp(source, 'collect', '采集', async () => {
    const job = await api.submitCollectJob(source.id)
    notifyJobsChanged()
    return waitForJob(job.id)
  })
}

function queueParse(source: Source): boolean {
  return enqueueSourceOp(source, 'parse', '解析', async () => {
    const job = await api.submitParseJob(source.id)
    notifyJobsChanged()
    return waitForJob(job.id)
  })
}

function queueResetCursor(source: Source): boolean {
  return enqueueSourceOp(source, 'reset-cursor', '重置水位', async () => {
    await api.resetSourceCursor(source.id)
    source.cursor_message_id = null
    return undefined
  })
}

function confirmResetCursor(source: Source) {
  dialog.warning({
    title: '重置采集水位',
    content: `确定重置 ${sourceLabel(source)}？已有原始文本不会删除。`,
    positiveText: '重置',
    negativeText: '取消',
    onPositiveClick: () => queueResetCursor(source),
  })
}

function queueResetParse(source: Source): boolean {
  return enqueueSourceOp(source, 'reset-parse', '重置解析', async () => {
    const count = await api.resetSourceParse(source.id)
    return `${count} 条原始文本已重新入队`
  })
}

function confirmResetParse(source: Source) {
  dialog.warning({
    title: '重置解析标记',
    content: `确定重置 ${sourceLabel(source)}？该源的原始文本将使用当前规则重新解析。`,
    positiveText: '重置解析',
    negativeText: '取消',
    onPositiveClick: () => queueResetParse(source),
  })
}

function queueToggle(source: Source, enabled: boolean): boolean {
  const kind = enabled ? 'enable' : 'disable'
  return enqueueSourceOp(source, kind, enabled ? '启用' : '停用', async () => {
    const updated = await api.updateSource(source.id, { enabled })
    source.enabled = updated.enabled
    return undefined
  })
}

const rowMenuOptions: DropdownOption[] = [
  { label: '编辑配置', key: 'edit' },
  { label: '重置水位', key: 'reset-cursor' },
  { label: '重置解析', key: 'reset-parse' },
  { type: 'divider', key: 'divider' },
  { label: '删除', key: 'delete' },
]

function onRowMenuSelect(key: string, source: Source) {
  if (key === 'edit') openEdit(source)
  else if (key === 'reset-cursor') confirmResetCursor(source)
  else if (key === 'reset-parse') confirmResetParse(source)
  else if (key === 'delete') confirmRemove(source)
}

function queueRemove(source: Source): boolean {
  return enqueueSourceOp(source, 'delete', '删除', async () => {
    await api.deleteSource(source.id)
    sources.value = sources.value.filter((item) => item.id !== source.id)
    total.value = Math.max(0, total.value - 1)
    if (source.consecutive_failures > 0) {
      failingCount.value = Math.max(0, failingCount.value - 1)
    }
    selectedIds.value = selectedIds.value.filter((id) => id !== source.id)
    return undefined
  })
}

function confirmRemove(source: Source) {
  dialog.warning({
    title: '删除采集源',
    content: `确定删除 ${sourceLabel(source)}？已采集的原始文本会保留。`,
    positiveText: '删除',
    negativeText: '取消',
    onPositiveClick: () => queueRemove(source),
  })
}

const bulkMenuOptions: DropdownOption[] = [
  { label: '重置水位', key: 'reset-cursor' },
  { label: '重置解析', key: 'reset-parse' },
  { type: 'divider', key: 'divider' },
  { label: '删除', key: 'delete' },
]

function queueSelected(action: OperationKind): void {
  let added = 0
  for (const source of selectedSources.value) {
    const queued =
      action === 'collect'
        ? queueCollect(source)
        : action === 'parse'
          ? queueParse(source)
          : action === 'enable'
            ? queueToggle(source, true)
            : action === 'disable'
              ? queueToggle(source, false)
              : action === 'reset-cursor'
                ? queueResetCursor(source)
                : action === 'reset-parse'
                  ? queueResetParse(source)
                  : queueRemove(source)
    added += Number(queued)
  }
  message.info(added > 0 ? `已加入 ${added} 个操作` : '所选操作已在队列中')
}

function confirmSelected(action: 'reset-cursor' | 'reset-parse' | 'delete'): void {
  const labels = {
    'reset-cursor': ['重置采集水位', '重置水位'],
    'reset-parse': ['重置解析标记', '重置解析'],
    delete: ['删除采集源', '删除'],
  } as const
  const [title, positiveText] = labels[action]
  dialog.warning({
    title,
    content: `确定对选中的 ${selectedSources.value.length} 个采集源执行“${positiveText}”？`,
    positiveText,
    negativeText: '取消',
    onPositiveClick: () => queueSelected(action),
  })
}

function onBulkMenuSelect(key: string): void {
  if (key === 'reset-cursor' || key === 'reset-parse' || key === 'delete') confirmSelected(key)
}

onMounted(async () => {
  void refresh()
  try {
    supported.value = await api.supportedSourceTypes()
  } catch {
    // 提示信息加载失败不影响主流程
  }
})

onUnmounted(() => {
  unmounted.value = true
  refreshToken += 1
  refreshController?.abort()
  disposeQueue()
  clearTimeout(refreshDebounce)
})
</script>

<template>
  <div class="page">
    <n-space align="center" justify="space-between" class="head">
      <n-space align="center" :size="8">
        <n-icon size="22" color="#2b7fff"><CloudUploadOutline /></n-icon>
        <n-h2 class="title">采集源</n-h2>
      </n-space>
      <n-space>
        <n-button size="small" :loading="loading" @click="refresh(true)">
          <template #icon><n-icon><RefreshOutline /></n-icon></template>
          刷新
        </n-button>
        <n-button size="small" type="primary" @click="showCreate = true">
          <template #icon><n-icon><AddOutline /></n-icon></template>
          登记采集源
        </n-button>
      </n-space>
    </n-space>

    <n-card size="small" class="mb">
      <n-space align="center" :size="12" wrap>
        <n-select
          v-model:value="sourceType"
          :options="SOURCE_TYPE_OPTIONS"
          clearable
          placeholder="全部类型"
          aria-label="按采集源类型筛选"
          style="width: 150px"
        />
        <n-select
          v-model:value="enabledFilter"
          :options="enabledOptions"
          clearable
          placeholder="是否启用"
          aria-label="按启用状态筛选"
          style="width: 130px"
        />
        <n-checkbox v-model:checked="failingOnly">
          仅看异常<template v-if="failingCount > 0">（{{ failingCount }}）</template>
        </n-checkbox>
        <n-text depth="3" class="num">共 {{ total }} 个</n-text>
      </n-space>
    </n-card>

    <n-alert v-if="error" type="error" class="mb">
      <n-space align="center" justify="space-between">
        <span>{{ error }}</span>
        <n-button size="tiny" secondary @click="refresh()">重试</n-button>
      </n-space>
    </n-alert>

    <OperationBar
      :selected-count="selectedSources.length"
      :running-count="runningOperations"
      :queued-count="queuedOperations"
      cancel-label="取消所有等待中的操作"
      @cancel="handleCancelQueued"
    >
      <template #actions>
        <n-button size="tiny" @click="queueSelected('collect')">采集</n-button>
        <n-button size="tiny" @click="queueSelected('parse')">解析</n-button>
        <n-button size="tiny" @click="queueSelected('enable')">启用</n-button>
        <n-button size="tiny" @click="queueSelected('disable')">停用</n-button>
        <n-dropdown trigger="click" :options="bulkMenuOptions" @select="onBulkMenuSelect">
          <n-button size="tiny">
            更多
            <template #icon><n-icon><EllipsisHorizontalOutline /></n-icon></template>
          </n-button>
        </n-dropdown>
      </template>
    </OperationBar>

    <n-spin :show="loading" class="table-scroll">
      <n-empty
        v-if="!loading && pagedItems.length === 0"
        :description="failingOnly ? '当前筛选下没有异常采集源' : '还没有采集源'"
        class="empty"
      >
        <template v-if="!failingOnly" #extra>
          <n-button size="small" @click="showCreate = true">登记第一个</n-button>
        </template>
      </n-empty>

      <n-table v-else :single-line="false" size="small">
        <thead>
          <tr>
            <th class="select-cell">
              <n-checkbox
                :checked="allSelected"
                :indeterminate="partlySelected"
                aria-label="选择当前页"
                @update:checked="toggleAll"
              />
            </th>
            <th
              v-for="col in COLUMNS"
              :key="col.key"
              :style="{ width: col.width }"
              :aria-sort="
                sortKey === col.key ? (sortOrder === 'asc' ? 'ascending' : 'descending') : undefined
              "
            >
              <button type="button" class="sortable" @click="toggleSort(col.key)">
                {{ col.label }}
                <span aria-hidden="true" class="sort-arrow" :class="{ active: sortKey === col.key }">
                  {{ sortKey === col.key && sortOrder === 'desc' ? '▼' : '▲' }}
                </span>
              </button>
            </th>
            <th style="width: 185px">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="s in pagedItems"
            :key="s.id"
            :class="{
              'row-failing': s.consecutive_failures > 0,
              'row-selected': selectedIdSet.has(s.id),
            }"
          >
            <td class="select-cell">
              <n-checkbox
                :checked="selectedIdSet.has(s.id)"
                :aria-label="`选择 ${sourceLabel(s)}`"
                @update:checked="(checked: boolean) => toggleSelected(s.id, checked)"
              />
            </td>
            <td>{{ SOURCE_TYPE_LABEL[s.source_type] ?? s.source_type }}</td>
            <td>
              <div class="source-name-line">
                <n-button
                  v-if="safeHref(s.url)"
                  text
                  tag="a"
                  :href="safeHref(s.url)"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {{ s.title || s.identifier }}
                </n-button>
                <span v-else>{{ s.title || s.identifier }}</span>
                <n-text code class="id-badge" :title="s.id">{{ shortId(s.id) }}</n-text>
              </div>
              <n-text v-if="s.last_error" type="error" class="err" :title="s.last_error">
                {{ s.consecutive_failures }} 次失败：{{ s.last_error }}
              </n-text>
            </td>
            <td class="num">{{ s.cursor_message_id ?? '-' }}</td>
            <td class="num">{{ s.total_collected.toLocaleString('zh-CN') }}</td>
            <td class="num">{{ s.raw_total.toLocaleString('zh-CN') }}</td>
            <td>
              <n-tooltip>
                <template #trigger>
                  <div class="parsed-cell">
                    <n-progress
                      type="line"
                      :percentage="parsedPercent(s)"
                      :show-indicator="false"
                      :height="6"
                      :border-radius="3"
                      color="#6D5EF8"
                      class="bar"
                    />
                    <span class="pct">{{ parsedPercent(s) }}%</span>
                  </div>
                </template>
                {{ s.raw_parsed }} / {{ s.raw_total }}
              </n-tooltip>
            </td>
            <td class="num">{{ s.resource_total.toLocaleString('zh-CN') }}</td>
            <td>
              <n-tooltip>
                <template #trigger><span>{{ fromNow(s.last_fetched_at) }}</span></template>
                最近成功：{{ formatTime(s.last_success_at) }}
              </n-tooltip>
            </td>
            <td>
              <n-switch
                size="small"
                :value="s.enabled"
                :loading="hasPending(s, 'enable') || hasPending(s, 'disable')"
                :aria-label="`${s.enabled ? '停用' : '启用'} ${sourceLabel(s)}`"
                @update:value="(v: boolean) => queueToggle(s, v)"
              />
            </td>
            <td>
              <n-space :size="4">
                <n-button
                  size="tiny"
                  :loading="hasPending(s, 'collect')"
                  @click="queueCollect(s)"
                >
                  采集
                </n-button>
                <n-button
                  size="tiny"
                  :loading="hasPending(s, 'parse')"
                  @click="queueParse(s)"
                >
                  解析
                </n-button>
                <n-dropdown
                  trigger="click"
                  :options="rowMenuOptions"
                  @select="(key: string) => onRowMenuSelect(key, s)"
                >
                  <n-button size="tiny" quaternary circle :aria-label="`${sourceLabel(s)} 更多操作`">
                    <template #icon><n-icon><EllipsisHorizontalOutline /></n-icon></template>
                  </n-button>
                </n-dropdown>
              </n-space>
            </td>
          </tr>
        </tbody>
      </n-table>
    </n-spin>

    <n-pagination
      v-if="total > size"
      class="pager"
      :page="page"
      :page-size="size"
      :item-count="total"
      show-quick-jumper
      show-size-picker
      :page-sizes="[10, 20, 50, 100]"
      @update:page="goto"
      @update:page-size="setSize"
    />

    <n-modal
      v-model:show="showCreate"
      preset="card"
      title="登记采集源"
      style="max-width: 520px"
    >
      <n-form-item label="采集源地址" :show-feedback="false">
        <n-input
          v-model:value="newUrl"
          placeholder="https://t.me/s/频道名"
          @keyup.enter="create"
        />
      </n-form-item>
      <n-text depth="3" class="hint">
        只需填地址，类型与标识会自动识别。当前支持：{{ supported.join('、') || '加载中…' }}
      </n-text>
      <template #footer>
        <n-space justify="end">
          <n-button size="small" @click="showCreate = false">取消</n-button>
          <n-button size="small" type="primary" :loading="creating" @click="create">
            登记
          </n-button>
        </n-space>
      </template>
    </n-modal>

    <n-modal
      v-model:show="showEdit"
      preset="card"
      :title="`编辑采集源 · ${editingSource ? sourceLabel(editingSource) : ''}`"
      style="max-width: 520px"
    >
      <n-form label-placement="top" size="small" @submit.prevent="saveEdit">
        <n-form-item label="显示名称">
          <n-input
            v-model:value="editTitle"
            clearable
            placeholder="留空则展示标识"
            @keyup.enter="saveEdit"
          />
        </n-form-item>
        <n-space :size="12" style="width: 100%">
          <n-form-item label="采集间隔（秒）" style="flex: 1">
            <n-input-number v-model:value="editInterval" :min="30" :max="86400" style="width: 100%" />
          </n-form-item>
          <n-form-item label="单次最多翻页" style="flex: 1">
            <n-input-number v-model:value="editMaxPages" :min="1" :max="50" style="width: 100%" />
          </n-form-item>
        </n-space>
        <n-form-item label="水位游标（cursor_message_id）" :show-feedback="false">
          <n-input
            v-model:value="editCursor"
            clearable
            placeholder="留空或回拨以重新采集历史消息"
            @keyup.enter="saveEdit"
          />
        </n-form-item>
      </n-form>
      <template #footer>
        <n-space justify="end">
          <n-button size="small" @click="showEdit = false">取消</n-button>
          <n-button size="small" type="primary" :loading="savingEdit" @click="saveEdit">
            保存
          </n-button>
        </n-space>
      </template>
    </n-modal>
  </div>
</template>

<style scoped>
:deep(tbody tr:nth-child(even)) {
  background: var(--surface-2);
}
:deep(tbody tr.row-failing) {
  box-shadow: inset 3px 0 0 #e88080;
}
:deep(tbody tr.row-selected) {
  background: var(--accent-soft);
}
.select-cell {
  width: 44px;
  text-align: center;
}
.source-name-line {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.id-badge {
  font-size: 11px;
  opacity: 0.55;
}
.num {
  font-variant-numeric: tabular-nums;
}
.parsed-cell {
  display: flex;
  align-items: center;
  gap: 8px;
}
.parsed-cell .bar {
  flex: 1;
  min-width: 48px;
}
.parsed-cell .pct {
  flex: none;
  width: 36px;
  text-align: right;
  font-size: 12px;
  opacity: 0.8;
  font-variant-numeric: tabular-nums;
}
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
.err {
  display: block;
  margin-top: 2px;
  font-size: 12px;
  max-width: 420px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sortable {
  appearance: none;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  font-weight: inherit;
  cursor: pointer;
  user-select: none;
  white-space: nowrap;
}
.sortable:hover {
  color: var(--focus-ring);
}
.sort-arrow {
  font-size: 10px;
  opacity: 0.25;
}
.sort-arrow.active {
  opacity: 1;
  color: var(--focus-ring);
}
.pager {
  margin-top: 20px;
  justify-content: center;
}
.hint {
  display: block;
  margin-top: 10px;
  font-size: 12px;
}
</style>
