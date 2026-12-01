<script setup lang="ts">
import {
  AlbumsOutline,
  ArrowForwardOutline,
  CloudDownloadOutline,
  CloudUploadOutline,
  DocumentTextOutline,
} from '@vicons/ionicons5'
import { useMessage } from 'naive-ui'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'

import { api } from '@/api/client'
import type { DailyTrendPoint, PipelineStats } from '@/api/types'
import type { BreakdownRow } from '@/components/BreakdownList.vue'
import BreakdownList from '@/components/BreakdownList.vue'
import TrendChart from '@/components/TrendChart.vue'
import { notifyJobsChanged } from '@/composables/useJobsSignal'
import {
  CHECK_STATUS_COLOR,
  CHECK_STATUS_LABEL,
  MEDIA_TYPE_COLOR,
  MEDIA_TYPE_LABEL,
  PARSE_STATUS_COLOR,
  PARSE_STATUS_LABEL,
  PROVIDER_COLOR,
  PROVIDER_LABEL,
} from '@/utils/display'

const router = useRouter()
const message = useMessage()

const stats = ref<PipelineStats | null>(null)
const trends = ref<DailyTrendPoint[]>([])
const loading = ref(false)
const error = ref<string | null>(null)
const submittingAction = ref<'enrich' | 'reconcile' | null>(null)

let loadToken = 0
let loadController: AbortController | null = null

async function load(forceRefresh = false, silent = false) {
  const token = ++loadToken
  loadController?.abort()
  const controller = new AbortController()
  loadController = controller
  if (!silent) loading.value = true
  error.value = null
  try {
    const trendsPromise = api
      .getDailyTrends(7, forceRefresh, controller.signal)
      .then((pts) => {
        if (token === loadToken) trends.value = pts
      })
      .catch(() => {
        // 趋势图非核心路径，老版后端无该接口时静默降级
      })
    const data = await api.getStats(forceRefresh, controller.signal)
    if (token !== loadToken) return
    stats.value = data
    void trendsPromise
  } catch (e) {
    if (token !== loadToken || (e instanceof DOMException && e.name === 'AbortError')) return
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    if (token === loadToken && !silent) loading.value = false
  }
}

async function triggerMaintenance(kind: 'enrich' | 'reconcile') {
  submittingAction.value = kind
  try {
    if (kind === 'enrich') {
      await api.submitEnrichJob(50)
      message.success('已提交 TMDB 热门作品富化任务，可在右上角后台任务查看进度')
    } else {
      await api.submitReconcileCountersJob()
      message.success('已提交冗余计数对账任务，可在右上角后台任务查看进度')
    }
    notifyJobsChanged()
  } catch (e) {
    message.error(e instanceof Error ? e.message : '提交任务失败')
  } finally {
    submittingAction.value = null
  }
}

const AUTO_REFRESH_MS = 30_000
const autoRefresh = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
let unmounted = false

function stopAutoRefresh() {
  if (timer !== undefined) {
    clearTimeout(timer)
    timer = undefined
  }
}

function scheduleAutoRefresh() {
  stopAutoRefresh()
  if (unmounted || !autoRefresh.value || document.hidden) return
  timer = setTimeout(() => {
    void load(true, true).finally(() => scheduleAutoRefresh())
  }, AUTO_REFRESH_MS)
}

function handleVisibilityChange() {
  if (document.hidden) {
    stopAutoRefresh()
  } else if (autoRefresh.value) {
    void load(true, true).finally(() => scheduleAutoRefresh())
  }
}

watch(autoRefresh, () => scheduleAutoRefresh())

onMounted(() => {
  document.addEventListener('visibilitychange', handleVisibilityChange)
  void load(false)
})

onUnmounted(() => {
  unmounted = true
  loadToken += 1
  loadController?.abort()
  stopAutoRefresh()
  document.removeEventListener('visibilitychange', handleVisibilityChange)
})

function rows(
  counts: Record<string, number> | undefined,
  labels?: Record<string, string>,
): BreakdownRow[] {
  if (!counts) return []
  return Object.entries(counts)
    .map(([key, value]) => ({ key, label: labels?.[key] ?? key, value }))
    .sort((a, b) => b.value - a.value)
}

/** 作品总数优先取 Work 层统计，兼容老版后端时回落 media_total。 */
const workTotal = computed(() => stats.value?.work_total ?? stats.value?.media_total ?? 0)
const workByType = computed(
  () => stats.value?.work_by_type ?? stats.value?.media_by_type ?? {},
)

/** 与网盘管理页统一口径：只用有明确结论（valid + invalid）做分母，网络 error 不拉低有效率。 */
const validRate = computed(() => {
  const by = stats.value?.resource_by_check
  if (!by) return null
  const concluded = (by.valid ?? 0) + (by.invalid ?? 0)
  if (concluded === 0) return null
  return Math.round(((by.valid ?? 0) / concluded) * 100)
})

const parseDoneRate = computed(() => {
  const s = stats.value
  if (!s || s.raw_total === 0) return null
  const finished = (s.raw_by_status.done ?? 0) + (s.raw_by_status.skipped ?? 0)
  return Math.round((finished / s.raw_total) * 100)
})

const validCount = computed(() => stats.value?.resource_by_check.valid ?? 0)
const totalTokens = computed(
  () => (stats.value?.extraction_input_tokens ?? 0) + (stats.value?.extraction_output_tokens ?? 0),
)

function drillRaw(row: BreakdownRow) {
  void router.push({ name: 'raw', query: { parse_status: row.key } })
}

function drillResourceStatus(row: BreakdownRow) {
  void router.push({ name: 'resources', query: { check_status: row.key } })
}

function drillResourceProvider(row: BreakdownRow) {
  void router.push({ name: 'resources', query: { provider: row.key } })
}

function drillWorkType(row: BreakdownRow) {
  void router.push({ name: 'media', query: { type: row.key } })
}
</script>

<template>
  <div class="page">
    <n-space align="center" justify="space-between" class="head">
      <n-h2 class="title">流水线大盘</n-h2>
      <n-space align="center" :size="10">
        <n-button
          size="small"
          secondary
          :loading="submittingAction === 'reconcile'"
          @click="triggerMaintenance('reconcile')"
        >
          对账计数
        </n-button>
        <n-button
          size="small"
          secondary
          :loading="submittingAction === 'enrich'"
          @click="triggerMaintenance('enrich')"
        >
          TMDB 富化
        </n-button>
        <n-checkbox v-model:checked="autoRefresh">
          自动刷新（{{ AUTO_REFRESH_MS / 1000 }}s）
        </n-checkbox>
        <n-button size="small" :loading="loading" @click="load(true)">刷新</n-button>
      </n-space>
    </n-space>

    <n-alert v-if="error" type="error">
      <n-space align="center" justify="space-between">
        <span>{{ error }}</span>
        <n-button size="tiny" secondary @click="load(true)">重试</n-button>
      </n-space>
    </n-alert>

    <n-spin :show="loading">
      <template v-if="stats">
        <n-alert
          v-if="stats.sources_failing > 0"
          type="warning"
          class="mb-alert"
          :show-icon="true"
        >
          <div class="alert-row">
            <span>当前有 {{ stats.sources_failing }} 个采集源连续采集失败，建议及时排查。</span>
            <n-button
              size="tiny"
              secondary
              type="warning"
              @click="router.push({ name: 'sources', query: { failing: '1' } })"
            >
              查看异常源
            </n-button>
          </div>
        </n-alert>

        <!-- 流水线漏斗总览：一眼看清采集 -> 解析 -> 作品 -> 有效资源的转化瓶颈 -->
        <div class="funnel-card">
          <div class="funnel-step">
            <span class="funnel-label">启用采集源</span>
            <strong class="funnel-num">{{ stats.sources_enabled.toLocaleString('zh-CN') }}</strong>
            <span class="funnel-sub">共 {{ stats.sources_total }} 个</span>
          </div>
          <n-icon class="funnel-arrow" size="16"><ArrowForwardOutline /></n-icon>
          <div class="funnel-step">
            <span class="funnel-label">原始文本</span>
            <strong class="funnel-num">{{ stats.raw_total.toLocaleString('zh-CN') }}</strong>
            <span class="funnel-sub">
              {{ parseDoneRate !== null ? `已解析 ${parseDoneRate}%` : '暂无文本' }}
            </span>
          </div>
          <n-icon class="funnel-arrow" size="16"><ArrowForwardOutline /></n-icon>
          <div class="funnel-step">
            <span class="funnel-label">作品 / 季</span>
            <strong class="funnel-num">{{ workTotal.toLocaleString('zh-CN') }}</strong>
            <span class="funnel-sub">{{ stats.media_total.toLocaleString('zh-CN') }} 季</span>
          </div>
          <n-icon class="funnel-arrow" size="16"><ArrowForwardOutline /></n-icon>
          <div class="funnel-step">
            <span class="funnel-label">有效网盘资源</span>
            <strong class="funnel-num funnel-valid">{{ validCount.toLocaleString('zh-CN') }}</strong>
            <span class="funnel-sub">
              {{ validRate !== null ? `明确结论有效率 ${validRate}%` : '尚未校验' }}
            </span>
          </div>
        </div>

        <n-grid :cols="4" :x-gap="12" :y-gap="12" class="mt" item-responsive responsive="screen">
          <n-gi span="4 s:2 m:1">
            <n-card size="small" class="stat-card">
              <div class="stat-icon accent-blue"><n-icon size="20"><CloudUploadOutline /></n-icon></div>
              <n-statistic label="采集源" :value="stats.sources_total" />
              <n-text depth="3" class="hint">
                启用 {{ stats.sources_enabled }}
                <n-text v-if="stats.sources_failing > 0" type="warning">
                  · {{ stats.sources_failing }} 个连续失败
                </n-text>
              </n-text>
            </n-card>
          </n-gi>
          <n-gi span="4 s:2 m:1">
            <n-card size="small" class="stat-card">
              <div class="stat-icon accent-amber"><n-icon size="20"><DocumentTextOutline /></n-icon></div>
              <n-statistic label="原始文本" :value="stats.raw_total" />
              <n-text depth="3" class="hint">
                待解析 {{ (stats.raw_by_status.pending ?? 0).toLocaleString('zh-CN') }}
              </n-text>
            </n-card>
          </n-gi>
          <n-gi span="4 s:2 m:1">
            <n-card size="small" class="stat-card">
              <div class="stat-icon accent-purple"><n-icon size="20"><AlbumsOutline /></n-icon></div>
              <n-statistic label="作品" :value="workTotal" />
              <n-text depth="3" class="hint">
                {{ stats.media_total.toLocaleString('zh-CN') }} 季 · 关联
                {{ stats.media_resource_total.toLocaleString('zh-CN') }} 条
              </n-text>
            </n-card>
          </n-gi>
          <n-gi span="4 s:2 m:1">
            <n-card size="small" class="stat-card">
              <div class="stat-icon accent-green"><n-icon size="20"><CloudDownloadOutline /></n-icon></div>
              <n-statistic label="网盘资源" :value="stats.resource_total" />
              <n-text depth="3" class="hint">
                <template v-if="validRate !== null">有效率 {{ validRate }}%</template>
                <template v-else>尚未校验</template>
                <template v-if="stats.resource_orphan > 0">
                  ·
                  <button
                    type="button"
                    class="hint-link"
                    @click="router.push({ name: 'resources', query: { orphan_only: '1' } })"
                  >
                    {{ stats.resource_orphan.toLocaleString('zh-CN') }} 条未归属
                  </button>
                </template>
              </n-text>
            </n-card>
          </n-gi>
        </n-grid>

        <n-card v-if="trends.length > 0" size="small" title="近 7 日流水线趋势" class="mt">
          <TrendChart :points="trends" />
        </n-card>

        <n-grid :cols="2" :x-gap="12" :y-gap="12" class="mt" item-responsive responsive="screen">
          <n-gi span="2 m:1">
            <n-card size="small" title="原始文本解析状态">
              <template #header-extra><n-text depth="3" class="drill-tip">点击钻取</n-text></template>
              <BreakdownList
                clickable
                :rows="rows(stats.raw_by_status, PARSE_STATUS_LABEL)"
                :colors="PARSE_STATUS_COLOR"
                @select="drillRaw"
              />
            </n-card>
          </n-gi>
          <n-gi span="2 m:1">
            <n-card size="small" title="资源校验状态">
              <template #header-extra><n-text depth="3" class="drill-tip">点击钻取</n-text></template>
              <BreakdownList
                clickable
                :rows="rows(stats.resource_by_check, CHECK_STATUS_LABEL)"
                :colors="CHECK_STATUS_COLOR"
                @select="drillResourceStatus"
              />
            </n-card>
          </n-gi>
          <n-gi span="2 m:1">
            <n-card size="small" title="按网盘分布">
              <template #header-extra><n-text depth="3" class="drill-tip">点击钻取</n-text></template>
              <BreakdownList
                clickable
                :rows="rows(stats.resource_by_provider, PROVIDER_LABEL)"
                :colors="PROVIDER_COLOR"
                @select="drillResourceProvider"
              />
            </n-card>
          </n-gi>
          <n-gi span="2 m:1">
            <n-card size="small" title="作品类型分布">
              <template #header-extra><n-text depth="3" class="drill-tip">点击钻取</n-text></template>
              <BreakdownList
                clickable
                :rows="rows(workByType, MEDIA_TYPE_LABEL)"
                :colors="MEDIA_TYPE_COLOR"
                @select="drillWorkType"
              />
            </n-card>
          </n-gi>
          <n-gi span="2 m:1">
            <n-card size="small" title="抽取器用量">
              <BreakdownList :rows="rows(stats.extraction_by_model)" />
            </n-card>
          </n-gi>
          <n-gi span="2 m:1">
            <n-card size="small" title="其他">
              <div class="kv">
                <span>抽取留档</span>
                <strong>{{ stats.extraction_total.toLocaleString('zh-CN') }}</strong>
              </div>
              <div class="kv">
                <span>季（Media）总数</span>
                <strong>{{ stats.media_total.toLocaleString('zh-CN') }}</strong>
              </div>
              <div class="kv">
                <span>作品↔资源关联</span>
                <strong>{{ stats.media_resource_total.toLocaleString('zh-CN') }}</strong>
              </div>
              <div class="kv">
                <span>校验历史</span>
                <strong>{{ stats.check_total.toLocaleString('zh-CN') }}</strong>
              </div>
              <div class="kv">
                <span>LLM Token 消耗</span>
                <strong>
                  {{ totalTokens.toLocaleString('zh-CN') }}
                  <span v-if="totalTokens > 0" class="tok-sub">
                    (入 {{ (stats.extraction_input_tokens ?? 0).toLocaleString('zh-CN') }} / 出
                    {{ (stats.extraction_output_tokens ?? 0).toLocaleString('zh-CN') }})
                  </span>
                </strong>
              </div>
            </n-card>
          </n-gi>
        </n-grid>
      </template>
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
.mt {
  margin-top: 12px;
}
.mb-alert {
  margin-bottom: 12px;
}
.alert-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.tok-sub {
  font-size: 11.5px;
  font-weight: 400;
  opacity: 0.65;
}
.hint {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.hint-link {
  appearance: none;
  border: 0;
  padding: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
  text-decoration: underline;
  text-underline-offset: 2px;
}
.hint-link:hover {
  color: var(--focus-ring);
}
.drill-tip {
  font-size: 11.5px;
}
.funnel-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 20px;
  border-radius: var(--radius-md);
  background: var(--surface-1);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--shadow-sm), var(--rim-highlight);
  overflow-x: auto;
}
.funnel-step {
  flex: 1 1 130px;
  min-width: 110px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.funnel-label {
  font-size: 12px;
  opacity: 0.6;
}
.funnel-num {
  font-size: 20px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.funnel-valid {
  color: #18a058;
}
.funnel-sub {
  font-size: 11.5px;
  opacity: 0.58;
  font-variant-numeric: tabular-nums;
}
.funnel-arrow {
  flex: none;
  opacity: 0.32;
}
.kv {
  display: flex;
  justify-content: space-between;
  padding: 5px 0;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.stat-card {
  position: relative;
  box-shadow: var(--rim-highlight);
  transition: box-shadow 0.15s var(--ease), transform 0.15s var(--ease);
}
.stat-card:hover {
  box-shadow: var(--shadow-md), var(--rim-highlight);
  transform: translateY(-1px);
}
.stat-icon {
  position: absolute;
  top: 12px;
  right: 12px;
  width: 34px;
  height: 34px;
  border-radius: var(--radius-sm);
  display: flex;
  align-items: center;
  justify-content: center;
}
.accent-blue {
  color: #2b7fff;
  background: rgba(43, 127, 255, 0.12);
}
.accent-amber {
  color: #d68f00;
  background: rgba(214, 143, 0, 0.14);
}
.accent-purple {
  color: #6d5ef8;
  background: rgba(109, 94, 248, 0.14);
}
.accent-green {
  color: #18a058;
  background: rgba(24, 160, 88, 0.14);
}
.stat-card :deep(.n-statistic-value) {
  font-size: 26px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
@media (max-width: 640px) {
  .funnel-arrow {
    display: none;
  }
  .funnel-card {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 14px;
  }
}
</style>
