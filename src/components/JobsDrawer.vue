<script setup lang="ts">
import { RefreshOutline, TrashOutline } from '@vicons/ionicons5'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'

import { api } from '@/api/client'
import type { AdminJob, Provider } from '@/api/types'
import { jobsSignal } from '@/composables/useJobsSignal'
import { formatTime, fromNow, PROVIDER_LABEL, shortId } from '@/utils/display'

const props = defineProps<{ show: boolean }>()
const emit = defineEmits<{ 'update:show': [value: boolean]; activeCount: [count: number] }>()

const jobs = ref<AdminJob[]>([])
const loading = ref(false)
const error = ref<string | null>(null)
let pollTimer: ReturnType<typeof setTimeout> | undefined
let inflightController: AbortController | null = null
let disposed = false

const KIND_LABEL: Record<AdminJob['kind'], string> = {
  collect: '采集',
  parse: '解析',
  verify: '校验',
  enrich: '富化',
  reconcile: '对账',
}

const STATUS_LABEL: Record<AdminJob['status'], string> = {
  queued: '排队中',
  running: '执行中',
  succeeded: '已完成',
  failed: '失败',
}

const STATUS_TYPE: Record<AdminJob['status'], 'default' | 'info' | 'success' | 'error'> = {
  queued: 'default',
  running: 'info',
  succeeded: 'success',
  failed: 'error',
}

const activeCount = computed(
  () => jobs.value.filter((j) => j.status === 'queued' || j.status === 'running').length,
)
const finishedCount = computed(
  () => jobs.value.filter((j) => j.status === 'succeeded' || j.status === 'failed').length,
)
const clearing = ref(false)

watch(activeCount, (count) => emit('activeCount', count), { immediate: true })

function targetDisplay(job: AdminJob): string {
  if (job.target_label) return job.target_label
  if (job.kind === 'verify' && job.target in PROVIDER_LABEL) {
    return PROVIDER_LABEL[job.target as Provider]
  }
  return job.target.length > 16 ? shortId(job.target) : job.target
}

async function clearFinished() {
  clearing.value = true
  try {
    await api.clearFinishedJobs()
    await refresh(true)
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    clearing.value = false
  }
}

function durationText(job: AdminJob): string {
  if (!job.started_at) return ''
  const end = job.finished_at ? new Date(job.finished_at).getTime() : Date.now()
  const sec = Math.max(0, Math.round((end - new Date(job.started_at).getTime()) / 1000))
  if (sec < 60) return `${sec}s`
  return `${Math.floor(sec / 60)}m ${sec % 60}s`
}

async function refresh(silent = false) {
  if (disposed) return
  inflightController?.abort()
  const controller = new AbortController()
  inflightController = controller
  if (!silent) loading.value = true
  error.value = null
  try {
    const data = await api.listJobs(controller.signal)
    if (disposed || inflightController !== controller) return
    jobs.value = data
  } catch (e) {
    if (disposed || (e instanceof DOMException && e.name === 'AbortError')) return
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    if (inflightController === controller) {
      inflightController = null
      if (!silent) loading.value = false
    }
  }
}

function stopPoll() {
  if (pollTimer !== undefined) {
    clearTimeout(pollTimer)
    pollTimer = undefined
  }
}

function scheduleNextPoll() {
  stopPoll()
  if (disposed || document.hidden) return
  // 只在存在活跃任务时自动轮询：抽屉打开 2.5s 刷新一次，抽屉收起 4s 刷新一次用于更新徽标
  if (activeCount.value === 0) return
  const delay = props.show ? 2500 : 4000
  pollTimer = setTimeout(() => {
    void refresh(true).finally(() => scheduleNextPoll())
  }, delay)
}

function handleVisibilityChange() {
  if (document.hidden) {
    stopPoll()
  } else if (activeCount.value > 0 || props.show) {
    void refresh(true).finally(() => scheduleNextPoll())
  }
}

watch(
  () => props.show,
  (open) => {
    if (open) {
      void refresh(false).finally(() => scheduleNextPoll())
    } else {
      scheduleNextPoll()
    }
  },
)

watch(activeCount, () => scheduleNextPoll())

watch(jobsSignal, () => {
  void refresh(true).finally(() => scheduleNextPoll())
})

onMounted(() => {
  document.addEventListener('visibilitychange', handleVisibilityChange)
  void refresh(true).finally(() => scheduleNextPoll())
})

onUnmounted(() => {
  disposed = true
  stopPoll()
  inflightController?.abort()
  document.removeEventListener('visibilitychange', handleVisibilityChange)
})
</script>

<template>
  <n-drawer
    :show="show"
    placement="right"
    :width="420"
    style="max-width: 100vw"
    @update:show="(v: boolean) => emit('update:show', v)"
  >
    <n-drawer-content closable :native-scrollbar="false">
      <template #header>
        <n-space align="center" justify="space-between" style="width: 100%">
          <span>后台运维任务</span>
          <n-space :size="4">
            <n-button
              v-if="finishedCount > 0"
              size="tiny"
              quaternary
              :loading="clearing"
              @click="clearFinished"
            >
              <template #icon><n-icon><TrashOutline /></n-icon></template>
              清空已完成
            </n-button>
            <n-button size="tiny" quaternary :loading="loading" @click="refresh(false)">
              <template #icon><n-icon><RefreshOutline /></n-icon></template>
              刷新
            </n-button>
          </n-space>
        </n-space>
      </template>

      <n-alert v-if="error" type="error" style="margin-bottom: 12px">
        <n-space align="center" justify="space-between">
          <span>{{ error }}</span>
          <n-button size="tiny" secondary @click="refresh(false)">重试</n-button>
        </n-space>
      </n-alert>

      <n-empty v-if="!loading && jobs.length === 0" description="暂无后台任务记录" style="padding: 48px 0" />

      <div v-else class="job-list">
        <div v-for="job in jobs" :key="job.id" class="job-item">
          <div class="job-head">
            <n-space align="center" :size="6">
              <n-tag size="small" :bordered="false" type="primary">{{ KIND_LABEL[job.kind] }}</n-tag>
              <n-tag size="small" :bordered="false" :type="STATUS_TYPE[job.status]">
                {{ STATUS_LABEL[job.status] }}
              </n-tag>
              <n-text code class="job-target" :title="job.target">
                {{ targetDisplay(job) }}
              </n-text>
            </n-space>
            <n-tooltip>
              <template #trigger>
                <span class="job-time">{{ fromNow(job.created_at) }}</span>
              </template>
              创建：{{ formatTime(job.created_at) }}
              <template v-if="durationText(job)"> · 耗时 {{ durationText(job) }}</template>
            </n-tooltip>
          </div>
          <p v-if="job.summary" class="job-desc">{{ job.summary }}</p>
          <p v-else-if="job.error" class="job-desc job-err">{{ job.error }}</p>
        </div>
      </div>
    </n-drawer-content>
  </n-drawer>
</template>

<style scoped>
.job-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.job-item {
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  border: 1px solid var(--border-subtle);
}
.job-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.job-target {
  font-size: 11px;
}
.job-time {
  font-size: 11.5px;
  opacity: 0.6;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.job-desc {
  margin: 6px 0 0;
  font-size: 12.5px;
  line-height: 1.5;
  opacity: 0.85;
  word-break: break-word;
}
.job-err {
  color: #e88080;
}
</style>
