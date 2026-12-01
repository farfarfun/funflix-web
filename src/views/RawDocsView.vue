<script setup lang="ts">
import { AddOutline, CopyOutline, DocumentTextOutline, RefreshOutline } from '@vicons/ionicons5'
import { useMessage } from 'naive-ui'
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { api } from '@/api/client'
import type { ParseStatus, RawDocument, SourceType } from '@/api/types'
import { usePagedList } from '@/composables/usePagedList'
import {
  formatTime,
  fromNow,
  PARSE_STATUS_LABEL,
  PARSE_STATUS_TYPE,
  safeHref,
  shortId,
  SOURCE_TYPE_LABEL,
  toOptions,
} from '@/utils/display'

const route = useRoute()
const router = useRouter()
const message = useMessage()

const PARSE_STATUS_OPTIONS = toOptions(PARSE_STATUS_LABEL)
const SOURCE_TYPE_OPTIONS = toOptions(SOURCE_TYPE_LABEL)

function parsePosInt(raw: unknown, min: number, max: number): number | null {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) return null
  const n = Number(raw)
  return Number.isInteger(n) && n >= min && n <= max ? n : null
}

const parseStatus = ref<ParseStatus | null>(null)
const sourceType = ref<SourceType | null>(null)
const sourceName = ref('')

const { items, total, page, size, loading, error, refresh, goto, reload, setSize } = usePagedList(
  (p, s, signal) =>
    api.listRaw(
      {
        parse_status: parseStatus.value,
        source_type: sourceType.value,
        source_name: sourceName.value.trim() || null,
        page: p,
        size: s,
      },
      signal,
    ),
  20,
)

let syncingFromUrl = false

function readFromUrl() {
  syncingFromUrl = true
  const q = route.query
  parseStatus.value =
    typeof q.parse_status === 'string' && q.parse_status in PARSE_STATUS_LABEL
      ? (q.parse_status as ParseStatus)
      : null
  sourceType.value =
    typeof q.source_type === 'string' && q.source_type in SOURCE_TYPE_LABEL
      ? (q.source_type as SourceType)
      : null
  sourceName.value = typeof q.source_name === 'string' ? q.source_name : ''
  size.value = parsePosInt(q.size, 1, 200) ?? 20
  page.value = parsePosInt(q.page, 1, 100000) ?? 1
  syncingFromUrl = false
}

function buildQuery(): Record<string, string> {
  const q: Record<string, string> = {}
  if (parseStatus.value) q.parse_status = parseStatus.value
  if (sourceType.value) q.source_type = sourceType.value
  if (sourceName.value.trim()) q.source_name = sourceName.value.trim()
  if (size.value !== 20) q.size = String(size.value)
  if (page.value > 1) q.page = String(page.value)
  return q
}

function syncUrl() {
  void router.replace({ query: buildQuery() })
}

function changePage(next: number) {
  goto(next)
  syncUrl()
}

function changeSize(next: number) {
  setSize(next)
  syncUrl()
}

let nameTimer: ReturnType<typeof setTimeout> | undefined
watch([parseStatus, sourceType], () => {
  if (syncingFromUrl) return
  page.value = 1
  syncUrl()
  reload()
})
watch(sourceName, () => {
  if (syncingFromUrl) return
  clearTimeout(nameTimer)
  nameTimer = setTimeout(() => {
    page.value = 1
    syncUrl()
    reload()
  }, 300)
})
watch(
  () => route.query,
  () => {
    const cur = JSON.stringify(buildQuery())
    readFromUrl()
    if (JSON.stringify(buildQuery()) !== cur) void refresh()
  },
)
onMounted(() => {
  readFromUrl()
  void refresh()
})
onUnmounted(() => clearTimeout(nameTimer))

async function copyContent(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    message.success('正文已复制')
  } catch {
    message.warning('当前环境不允许自动复制，请手动选中复制')
  }
}

// --- 详情与单条重解析 ---
const detail = ref<RawDocument | null>(null)
const detailLoading = ref(false)
const detailError = ref<string | null>(null)
const showDetail = ref(false)
const reparsingIds = ref(new Set<string>())
let detailToken = 0

async function open(id: string) {
  const token = ++detailToken
  showDetail.value = true
  detailLoading.value = true
  detailError.value = null
  detail.value = null
  try {
    const doc = await api.getRaw(id)
    if (token !== detailToken) return
    detail.value = doc
  } catch (e) {
    if (token !== detailToken) return
    detailError.value = e instanceof Error ? e.message : String(e)
  } finally {
    if (token === detailToken) detailLoading.value = false
  }
}

async function reparse(id: string) {
  if (reparsingIds.value.has(id)) return
  reparsingIds.value = new Set(reparsingIds.value).add(id)
  try {
    const updated = await api.reparseRaw(id)
    if (detail.value?.id === id) detail.value = updated
    message.success(`重解析完成：${PARSE_STATUS_LABEL[updated.parse_status]}`)
    void refresh()
  } catch (e) {
    message.error(e instanceof Error ? e.message : '重解析失败')
  } finally {
    const next = new Set(reparsingIds.value)
    next.delete(id)
    reparsingIds.value = next
  }
}

// --- 手工录入原始文本 ---
const showCreate = ref(false)
const creating = ref(false)
const newSourceType = ref<SourceType>('manual')
const newSourceName = ref('')
const newContent = ref('')

async function submitCreate() {
  const content = newContent.value.trim()
  if (!content) {
    message.warning('请输入原始分享文本')
    return
  }
  creating.value = true
  try {
    await api.createRaw({
      content,
      source_type: newSourceType.value,
      source_name: newSourceName.value.trim() || null,
    })
    message.success('已录入原始文本队列')
    showCreate.value = false
    newContent.value = ''
    newSourceName.value = ''
    void refresh()
  } catch (e) {
    message.error(e instanceof Error ? e.message : '录入失败')
  } finally {
    creating.value = false
  }
}
</script>

<template>
  <div class="page">
    <n-space align="center" justify="space-between" class="head">
      <n-space align="center" :size="8">
        <n-icon size="22" color="#d68f00"><DocumentTextOutline /></n-icon>
        <n-h2 class="title-text">原始文本</n-h2>
      </n-space>
      <n-space>
        <n-button size="small" :loading="loading" @click="refresh">
          <template #icon><n-icon><RefreshOutline /></n-icon></template>
          刷新
        </n-button>
        <n-button size="small" type="primary" @click="showCreate = true">
          <template #icon><n-icon><AddOutline /></n-icon></template>
          手工录入
        </n-button>
      </n-space>
    </n-space>

    <n-card size="small">
      <n-space align="center" :size="12" wrap>
        <n-select
          v-model:value="parseStatus"
          :options="PARSE_STATUS_OPTIONS"
          clearable
          placeholder="全部解析状态"
          aria-label="按解析状态筛选"
          style="width: 155px"
        />
        <n-select
          v-model:value="sourceType"
          :options="SOURCE_TYPE_OPTIONS"
          clearable
          placeholder="全部来源类型"
          aria-label="按来源类型筛选"
          style="width: 165px"
        />
        <n-input
          v-model:value="sourceName"
          clearable
          placeholder="搜索来源名称"
          :input-props="{ 'aria-label': '搜索来源名称' }"
          style="width: 200px"
        />
        <n-text depth="3" class="num">共 {{ total.toLocaleString('zh-CN') }} 条</n-text>
      </n-space>
    </n-card>

    <n-alert v-if="error" type="error" class="mt">
      <n-space align="center" justify="space-between">
        <span>{{ error }}</span>
        <n-button size="tiny" secondary @click="refresh">重试</n-button>
      </n-space>
    </n-alert>

    <n-spin :show="loading" class="table-scroll">
      <n-empty v-if="!loading && items.length === 0" description="没有原始文本" class="empty" />
      <n-table v-else :single-line="false" size="small" class="mt">
        <thead>
          <tr>
            <th style="width: 84px">ID</th>
            <th style="width: 120px">来源类型</th>
            <th>来源名称</th>
            <th style="width: 100px">解析状态</th>
            <th style="width: 70px">尝试</th>
            <th style="width: 120px">采集时间</th>
            <th style="width: 140px">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="d in items" :key="d.id">
            <td><n-text code style="font-size: 11px" :title="d.id">{{ shortId(d.id) }}</n-text></td>
            <td>{{ SOURCE_TYPE_LABEL[d.source_type] ?? d.source_type }}</td>
            <td>{{ d.source_name ?? '-' }}</td>
            <td>
              <n-tag size="small" :bordered="false" :type="PARSE_STATUS_TYPE[d.parse_status]">
                {{ PARSE_STATUS_LABEL[d.parse_status] }}
              </n-tag>
            </td>
            <td class="num">{{ d.parse_attempts }}</td>
            <td>
              <n-tooltip>
                <template #trigger><span>{{ fromNow(d.collected_at) }}</span></template>
                {{ formatTime(d.collected_at) }}
              </n-tooltip>
            </td>
            <td>
              <n-space :size="6">
                <n-button size="tiny" @click="open(d.id)">查看</n-button>
                <n-button
                  size="tiny"
                  secondary
                  :loading="reparsingIds.has(d.id)"
                  @click="reparse(d.id)"
                >
                  重解析
                </n-button>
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
      @update:page="changePage"
      @update:page-size="changeSize"
    />

    <n-modal
      v-model:show="showDetail"
      preset="card"
      title="原始文本"
      style="max-width: 820px"
      :bordered="false"
    >
      <template #header-extra>
        <n-space v-if="detail" :size="6">
          <n-button size="tiny" quaternary @click="copyContent(detail.content)">
            <template #icon><n-icon><CopyOutline /></n-icon></template>
            复制正文
          </n-button>
          <n-button
            size="tiny"
            type="primary"
            secondary
            :loading="reparsingIds.has(detail.id)"
            @click="reparse(detail.id)"
          >
            立即重解析
          </n-button>
        </n-space>
      </template>
      <n-spin :show="detailLoading">
        <n-alert v-if="detailError" type="error">{{ detailError }}</n-alert>
        <template v-else-if="detail">
          <n-descriptions bordered size="small" :column="2" label-placement="left" class="mb">
            <n-descriptions-item label="来源">
              {{ detail.source_name ?? '-' }}
            </n-descriptions-item>
            <n-descriptions-item label="解析状态">
              <n-tag size="small" :bordered="false" :type="PARSE_STATUS_TYPE[detail.parse_status]">
                {{ PARSE_STATUS_LABEL[detail.parse_status] }}
              </n-tag>
            </n-descriptions-item>
            <n-descriptions-item label="发布时间">
              {{ formatTime(detail.published_at) }}
            </n-descriptions-item>
            <n-descriptions-item label="原帖">
              <n-button
                v-if="safeHref(detail.source_url)"
                text
                tag="a"
                :href="safeHref(detail.source_url)"
                target="_blank"
                rel="noopener noreferrer"
              >
                打开
              </n-button>
              <span v-else>-</span>
            </n-descriptions-item>
            <n-descriptions-item label="内容指纹" :span="2">
              <n-text code style="font-size: 11px">{{ detail.content_hash }}</n-text>
            </n-descriptions-item>
          </n-descriptions>

          <n-alert v-if="detail.parse_error" type="error" class="mb" title="解析错误">
            {{ detail.parse_error }}
          </n-alert>

          <n-log :log="detail.content" :rows="18" language="text" />
        </template>
      </n-spin>
    </n-modal>

    <n-modal
      v-model:show="showCreate"
      preset="card"
      title="手工录入原始文本"
      style="max-width: 640px"
    >
      <n-form label-placement="top">
        <n-space :size="12" wrap style="margin-bottom: 12px">
          <n-select
            v-model:value="newSourceType"
            :options="SOURCE_TYPE_OPTIONS"
            aria-label="录入来源类型"
            style="width: 170px"
          />
          <n-input
            v-model:value="newSourceName"
            placeholder="来源名称（可选，如：手工整理）"
            style="width: 240px"
          />
        </n-space>
        <n-input
          v-model:value="newContent"
          type="textarea"
          :rows="8"
          placeholder="粘贴包含片名与网盘链接的分享文本…"
        />
      </n-form>
      <template #footer>
        <n-space justify="end">
          <n-button size="small" @click="showCreate = false">取消</n-button>
          <n-button size="small" type="primary" :loading="creating" @click="submitCreate">
            提交入库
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
.head {
  margin-bottom: 16px;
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
  margin-bottom: 12px;
}
.empty {
  padding: 48px 0;
}
.pager {
  margin-top: 20px;
  justify-content: center;
}
@media (max-width: 640px) {
  :deep(.n-descriptions-table-row) {
    display: flex;
    flex-direction: column;
  }
}
</style>
