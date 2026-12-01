<script setup lang="ts">
import {
  AppsOutline,
  ArrowUpOutline,
  CloseCircleOutline,
  GridOutline,
  ListOutline,
  OptionsOutline,
  PricetagOutline,
  SearchOutline,
  TimeOutline,
} from '@vicons/ionicons5'
import type { InputInst } from 'naive-ui'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { isAdmin } from '@/api/auth'
import { api } from '@/api/client'
import type { MediaType, PopularTag, Provider, Quality, WorkSort } from '@/api/types'
import MediaListRow from '@/components/MediaListRow.vue'
import PosterCard from '@/components/PosterCard.vue'
import { usePagedList } from '@/composables/usePagedList'
import {
  MEDIA_TYPE_COLOR,
  MEDIA_TYPE_LABEL,
  NON_VIDEO_MEDIA_TYPES,
  PROVIDER_LABEL,
  QUALITY_LABEL,
  toOptions,
} from '@/utils/display'
import { storageGet, storageRemove, storageSet } from '@/utils/storage'

const SKELETON_COUNT = 12
const PROVIDER_OPTIONS = toOptions(PROVIDER_LABEL)
const IS_MAC = typeof navigator !== 'undefined' && /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent)
const SEARCH_SHORTCUT_HINT = IS_MAC ? '⌘K' : 'Ctrl K'

type ViewMode = 'list' | 'card-sm' | 'card-lg'
const VIEW_KEY = 'funflix.mediaViewMode'
const VIEW_MODES: { mode: ViewMode; icon: typeof ListOutline; label: string }[] = [
  { mode: 'list', icon: ListOutline, label: '列表' },
  { mode: 'card-sm', icon: AppsOutline, label: '小图卡片' },
  { mode: 'card-lg', icon: GridOutline, label: '大图卡片' },
]
const storedMode = storageGet(VIEW_KEY)
const viewMode = ref<ViewMode>(
  storedMode === 'list' || storedMode === 'card-sm' || storedMode === 'card-lg'
    ? storedMode
    : 'list',
)
watch(viewMode, (v) => storageSet(VIEW_KEY, v))

// --- 最近搜索历史（最多保留 8 条，跨会话持久化） ---
const RECENT_KEY = 'funflix.recentSearches'
const MAX_RECENT = 8
function loadRecent(): string[] {
  try {
    const raw = JSON.parse(storageGet(RECENT_KEY) ?? '[]')
    return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === 'string').slice(0, MAX_RECENT) : []
  } catch {
    return []
  }
}
const recentSearches = ref<string[]>(loadRecent())
function saveRecent(term: string) {
  const cleaned = term.trim()
  if (cleaned.length < 2) return
  const next = [cleaned, ...recentSearches.value.filter((t) => t !== cleaned)].slice(0, MAX_RECENT)
  recentSearches.value = next
  storageSet(RECENT_KEY, JSON.stringify(next))
}
function removeRecent(term: string) {
  recentSearches.value = recentSearches.value.filter((t) => t !== term)
  storageSet(RECENT_KEY, JSON.stringify(recentSearches.value))
}
function clearRecent() {
  recentSearches.value = []
  storageRemove(RECENT_KEY)
}

// --- 回到顶部按钮 ---
const showBackTop = ref(false)
function onScroll() {
  showBackTop.value = window.scrollY > 400
}
function scrollToTop() {
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

const SORT_OPTIONS: { label: string; value: WorkSort }[] = [
  { label: '最新入库', value: 'latest' },
  { label: '资源最多', value: 'resources' },
  { label: '有效最多', value: 'valid' },
]

const QUALITY_OPTIONS: { label: string; value: Quality }[] = (
  ['4k', '1080p', '720p', 'sd'] as Quality[]
).map((value) => ({ label: QUALITY_LABEL[value], value }))

const route = useRoute()
const router = useRouter()

const searchRef = ref<InputInst | null>(null)
const keyword = ref('')
const mediaType = ref<MediaType | null>(null)
const year = ref<number | null>(null)
const validOnly = ref(false)
const provider = ref<Provider | null>(null)
const quality = ref<Quality | null>(null)
const tag = ref<string | null>(null)
const sort = ref<WorkSort>('latest')
const popularTags = ref<PopularTag[]>([])

const TYPE_OPTIONS = Object.keys(MEDIA_TYPE_LABEL) as MediaType[]
const VIDEO_TYPE_OPTIONS = TYPE_OPTIONS.filter((t) => !NON_VIDEO_MEDIA_TYPES.includes(t))
const NON_VIDEO_TYPE_OPTIONS = TYPE_OPTIONS.filter((t) => NON_VIDEO_MEDIA_TYPES.includes(t))

const moreFiltersOpen = ref(false)
const secondaryFilterCount = computed(() => {
  let n = 0
  if (year.value !== null) n += 1
  if (provider.value !== null) n += 1
  if (quality.value !== null) n += 1
  if (mediaType.value !== null && NON_VIDEO_MEDIA_TYPES.includes(mediaType.value)) n += 1
  return n
})

interface ActiveFilterChip {
  key: string
  label: string
  clear: () => void
}

const activeFilterChips = computed<ActiveFilterChip[]>(() => {
  const chips: ActiveFilterChip[] = []
  if (mediaType.value !== null) {
    chips.push({
      key: 'type',
      label: `类型：${MEDIA_TYPE_LABEL[mediaType.value]}`,
      clear: () => {
        mediaType.value = null
      },
    })
  }
  if (year.value !== null) {
    chips.push({
      key: 'year',
      label: `年份：${year.value}`,
      clear: () => {
        year.value = null
      },
    })
  }
  if (provider.value !== null) {
    chips.push({
      key: 'provider',
      label: `网盘：${PROVIDER_LABEL[provider.value]}`,
      clear: () => {
        provider.value = null
      },
    })
  }
  if (quality.value !== null) {
    chips.push({
      key: 'quality',
      label: `画质：${QUALITY_LABEL[quality.value]}`,
      clear: () => {
        quality.value = null
      },
    })
  }
  if (tag.value) {
    chips.push({
      key: 'tag',
      label: `标签：${tag.value}`,
      clear: () => {
        tag.value = null
      },
    })
  }
  if (validOnly.value) {
    chips.push({
      key: 'valid',
      label: '只看可用资源',
      clear: () => {
        validOnly.value = false
      },
    })
  }
  return chips
})

const { items, total, page, size, loading, error, refresh, goto, reload, setSize } = usePagedList(
  (p, s, signal) =>
    api.listWorks(
      {
        keyword: keyword.value.trim(),
        media_type: mediaType.value,
        year: year.value,
        valid_only: validOnly.value,
        provider: provider.value,
        quality: quality.value,
        tag: tag.value,
        sort: sort.value,
        page: p,
        size: s,
      },
      signal,
    ),
  30,
)

function selectType(t: MediaType | null) {
  mediaType.value = mediaType.value === t ? null : t
}

function selectTag(name: string) {
  tag.value = tag.value === name ? null : name
}

const hasCustomActiveTag = computed(
  () => Boolean(tag.value) && !popularTags.value.some((t) => t.name === tag.value),
)

let applyingFromUrl = false

function parseSort(raw: unknown): WorkSort {
  return raw === 'resources' || raw === 'valid' ? raw : 'latest'
}

function parseBoundedInt(raw: unknown, min: number, max: number): number | null {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) return null
  const val = Number(raw)
  return Number.isInteger(val) && val >= min && val <= max ? val : null
}

function readFromUrl() {
  applyingFromUrl = true
  const q = route.query
  keyword.value = typeof q.q === 'string' ? q.q : ''
  mediaType.value =
    typeof q.type === 'string' && q.type in MEDIA_TYPE_LABEL ? (q.type as MediaType) : null
  year.value = parseBoundedInt(q.year, 1888, 2100)
  validOnly.value = q.valid === '1'
  provider.value =
    typeof q.provider === 'string' && q.provider in PROVIDER_LABEL ? (q.provider as Provider) : null
  quality.value =
    typeof q.quality === 'string' && q.quality in QUALITY_LABEL ? (q.quality as Quality) : null
  tag.value = typeof q.tag === 'string' && q.tag.trim() ? q.tag.trim() : null
  sort.value = parseSort(q.sort)
  const parsedSize = parseBoundedInt(q.size, 1, 100)
  if (parsedSize !== null) size.value = parsedSize
  page.value = parseBoundedInt(q.page, 1, 100000) ?? 1
  void nextTick(() => {
    applyingFromUrl = false
  })
}

function buildQuery(): Record<string, string> {
  const q: Record<string, string> = {}
  if (keyword.value.trim()) q.q = keyword.value.trim()
  if (mediaType.value) q.type = mediaType.value
  if (year.value) q.year = String(year.value)
  if (validOnly.value) q.valid = '1'
  if (provider.value) q.provider = provider.value
  if (quality.value) q.quality = quality.value
  if (tag.value) q.tag = tag.value
  if (sort.value !== 'latest') q.sort = sort.value
  if (size.value !== 30) q.size = String(size.value)
  if (page.value > 1) q.page = String(page.value)
  return q
}

function serialize(q: Record<string, unknown>): string {
  return Object.keys(q)
    .filter((k) => q[k] !== undefined && q[k] !== null && q[k] !== '')
    .sort()
    .map((k) => `${k}=${String(q[k])}`)
    .join('&')
}

function writeToUrl() {
  void router.replace({ query: buildQuery() })
}

let timer: ReturnType<typeof setTimeout> | undefined
const debouncing = ref(false)

function applyFilters(delay: number) {
  if (applyingFromUrl) return
  clearTimeout(timer)
  if (delay > 0) debouncing.value = true
  timer = setTimeout(() => {
    debouncing.value = false
    if (keyword.value.trim()) saveRecent(keyword.value)
    page.value = 1
    writeToUrl()
    reload()
  }, delay)
}

function isValidYearInput(v: number | null): boolean {
  return v === null || (Number.isInteger(v) && v >= 1888 && v <= 2100)
}

const hasActiveFilters = computed(
  () =>
    keyword.value.trim() !== '' ||
    mediaType.value !== null ||
    year.value !== null ||
    validOnly.value ||
    provider.value !== null ||
    quality.value !== null ||
    tag.value !== null ||
    sort.value !== 'latest',
)

async function clearFilters() {
  applyingFromUrl = true
  clearTimeout(timer)
  debouncing.value = false
  keyword.value = ''
  mediaType.value = null
  year.value = null
  validOnly.value = false
  provider.value = null
  quality.value = null
  tag.value = null
  sort.value = 'latest'
  page.value = 1
  try {
    await router.replace({ query: size.value !== 30 ? { size: String(size.value) } : {} })
  } finally {
    await nextTick()
    applyingFromUrl = false
  }
  void refresh()
}

watch(keyword, () => applyFilters(300))
watch(year, (val) => {
  // 正在输入 1~3 位数字时不提前发无效请求，等输满 4 位有效年份或清空再查
  if (isValidYearInput(val)) applyFilters(300)
})
watch([mediaType, validOnly, provider, quality, tag, sort], () => applyFilters(0))

function changePage(next: number) {
  goto(next)
  writeToUrl()
}

function changeSize(next: number) {
  setSize(next)
  writeToUrl()
}

// 全局快捷键 `/` 或 `Cmd/Ctrl + K` 快速聚焦搜索框
function onKeydown(e: KeyboardEvent) {
  const target = e.target as HTMLElement | null
  const inInput =
    target?.tagName === 'INPUT' ||
    target?.tagName === 'TEXTAREA' ||
    target?.isContentEditable === true
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    searchRef.value?.focus()
  } else if (e.key === '/' && !inInput && !e.metaKey && !e.ctrlKey && !e.altKey) {
    e.preventDefault()
    searchRef.value?.focus()
  }
}

watch(
  () => route.query,
  () => {
    if (applyingFromUrl) return
    if (serialize(route.query as Record<string, unknown>) === serialize(buildQuery())) return
    readFromUrl()
    void refresh()
  },
)

onMounted(() => {
  readFromUrl()
  if (secondaryFilterCount.value > 0) moreFiltersOpen.value = true
  void refresh()
  void api
    .popularTags(16)
    .then((tags) => {
      popularTags.value = tags
    })
    .catch(() => {
      // 热门标签非核心路径，加载失败静默降级
    })
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('scroll', onScroll, { passive: true })
})

onUnmounted(() => {
  clearTimeout(timer)
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('scroll', onScroll)
})
</script>

<template>
  <div class="page">
    <h1 class="sr-only">作品检索</h1>
    <div class="toolbar">
      <div class="toolbar-top">
        <n-input
          ref="searchRef"
          v-model:value="keyword"
          clearable
          size="large"
          placeholder="搜索剧名、原名或别名"
          :input-props="{ 'aria-label': '搜索作品' }"
          class="search"
          @keydown.esc="keyword ? (keyword = '') : searchRef?.blur()"
        >
          <template #prefix>
            <n-icon :depth="3"><SearchOutline /></n-icon>
          </template>
          <template #suffix>
            <n-spin v-if="debouncing" :size="14" />
            <kbd v-else-if="!keyword" class="kbd-hint" aria-hidden="true">{{ SEARCH_SHORTCUT_HINT }}</kbd>
          </template>
        </n-input>

        <n-button-group class="view-switch">
          <n-tooltip v-for="vm in VIEW_MODES" :key="vm.mode">
            <template #trigger>
              <n-button
                size="small"
                :type="viewMode === vm.mode ? 'primary' : 'default'"
                :ghost="viewMode === vm.mode"
                :aria-label="vm.label"
                :aria-pressed="viewMode === vm.mode"
                @click="viewMode = vm.mode"
              >
                <n-icon :size="16"><component :is="vm.icon" /></n-icon>
              </n-button>
            </template>
            {{ vm.label }}
          </n-tooltip>
        </n-button-group>
      </div>

      <div v-if="recentSearches.length > 0 && !keyword" class="recent-row" aria-label="最近搜索">
        <span class="recent-label">
          <n-icon :size="13"><TimeOutline /></n-icon>
          最近搜索
        </span>
        <span v-for="term in recentSearches" :key="term" class="recent-chip">
          <button type="button" class="recent-term" @click="keyword = term">
            {{ term }}
          </button>
          <button
            type="button"
            class="recent-del"
            :aria-label="`删除历史搜索 ${term}`"
            @click="removeRecent(term)"
          >
            ×
          </button>
        </span>
        <button type="button" class="recent-clear" @click="clearRecent">清空</button>
      </div>

      <div class="filters" role="group" aria-label="作品筛选">
        <div class="pills" role="group" aria-label="影视类型">
          <button
            type="button"
            class="pill"
            :class="{ active: mediaType === null }"
            :aria-pressed="mediaType === null"
            @click="selectType(null)"
          >
            全部影视
          </button>
          <button
            v-for="t in VIDEO_TYPE_OPTIONS"
            :key="t"
            type="button"
            class="pill"
            :class="{ active: mediaType === t }"
            :style="
              mediaType === t ? { background: MEDIA_TYPE_COLOR[t], borderColor: MEDIA_TYPE_COLOR[t] } : {}
            "
            :aria-pressed="mediaType === t"
            @click="selectType(t)"
          >
            {{ MEDIA_TYPE_LABEL[t] }}
          </button>
        </div>

        <n-select
          v-model:value="sort"
          :options="SORT_OPTIONS"
          aria-label="排序方式"
          class="sort-select"
        />
        <n-checkbox v-model:checked="validOnly">只看可用</n-checkbox>
        <n-button
          size="small"
          :type="moreFiltersOpen || secondaryFilterCount > 0 ? 'primary' : 'default'"
          :secondary="moreFiltersOpen || secondaryFilterCount > 0"
          :aria-expanded="moreFiltersOpen"
          @click="moreFiltersOpen = !moreFiltersOpen"
        >
          <template #icon><n-icon><OptionsOutline /></n-icon></template>
          更多筛选
          <span v-if="secondaryFilterCount > 0" class="filter-badge">{{ secondaryFilterCount }}</span>
        </n-button>
        <n-text depth="3" class="total" aria-live="polite">
          共 {{ total.toLocaleString('zh-CN') }} 部
        </n-text>
      </div>

      <div v-if="moreFiltersOpen" class="more-filters" role="group" aria-label="高级筛选">
        <n-input-number
          v-model:value="year"
          clearable
          :show-button="false"
          :min="1888"
          :max="2100"
          placeholder="上映年份"
          :input-props="{ 'aria-label': '上映年份' }"
          class="year-input"
        />
        <n-select
          v-model:value="provider"
          :options="PROVIDER_OPTIONS"
          clearable
          placeholder="全部网盘"
          aria-label="网盘来源"
          class="provider-select"
        />
        <n-select
          v-model:value="quality"
          :options="QUALITY_OPTIONS"
          clearable
          placeholder="全部画质"
          aria-label="画质筛选"
          class="quality-select"
        />
        <div class="non-video-pills" role="group" aria-label="非影视类型">
          <span class="recent-label">非影视</span>
          <button
            v-for="t in NON_VIDEO_TYPE_OPTIONS"
            :key="t"
            type="button"
            class="pill pill-alt"
            :class="{ active: mediaType === t }"
            :style="
              mediaType === t ? { background: MEDIA_TYPE_COLOR[t], borderColor: MEDIA_TYPE_COLOR[t] } : {}
            "
            :aria-pressed="mediaType === t"
            @click="selectType(t)"
          >
            {{ MEDIA_TYPE_LABEL[t] }}
          </button>
        </div>
      </div>

      <div v-if="activeFilterChips.length > 0" class="active-chips" aria-label="已选筛选条件">
        <button
          v-for="chip in activeFilterChips"
          :key="chip.key"
          type="button"
          class="active-chip"
          @click="chip.clear()"
        >
          {{ chip.label }}
          <span aria-hidden="true">×</span>
        </button>
        <n-button
          v-if="hasActiveFilters"
          text
          size="small"
          class="clear-filters"
          @click="clearFilters"
        >
          <template #icon><n-icon><CloseCircleOutline /></n-icon></template>
          全部清除
        </n-button>
      </div>

      <div
        v-if="popularTags.length > 0 || hasCustomActiveTag"
        class="tags-row"
        role="group"
        aria-label="热门标签"
      >
        <span class="recent-label">
          <n-icon :size="13"><PricetagOutline /></n-icon>
          热门标签
        </span>
        <button
          v-if="hasCustomActiveTag && tag"
          type="button"
          class="tag-chip active"
          :aria-pressed="true"
          @click="tag = null"
        >
          {{ tag }} ×
        </button>
        <button
          v-for="t in popularTags"
          :key="t.id"
          type="button"
          class="tag-chip"
          :class="{ active: tag === t.name }"
          :aria-pressed="tag === t.name"
          @click="selectTag(t.name)"
        >
          {{ t.name }}
        </button>
      </div>
    </div>

    <n-alert v-if="error" type="error" class="mt">
      <div class="error-content">
        <span>{{ error }}</span>
        <n-button text type="error" @click="refresh">重试</n-button>
      </div>
    </n-alert>

    <div
      v-if="loading && items.length === 0 && !error"
      class="mt"
      :class="
        viewMode === 'list' ? 'skeleton-list' : ['grid', viewMode === 'card-sm' ? 'grid-sm' : 'grid-lg']
      "
    >
      <template v-if="viewMode === 'list'">
        <div v-for="i in SKELETON_COUNT" :key="i" class="skeleton-row">
          <n-skeleton class="skeleton-thumb" :sharp="false" />
          <div class="skeleton-lines">
            <n-skeleton text width="42%" />
            <n-skeleton text width="68%" />
          </div>
        </div>
      </template>
      <n-skeleton
        v-for="i in SKELETON_COUNT"
        v-else
        :key="i"
        class="skeleton-poster"
        :sharp="false"
      />
    </div>

    <n-spin v-else-if="!error" :show="loading">
      <n-empty
        v-if="!loading && items.length === 0"
        :description="
          hasActiveFilters ? '没有匹配的作品，换个关键词或筛选条件试试' : '库里还没有作品'
        "
        class="mt-lg"
      >
        <template v-if="isAdmin && !hasActiveFilters" #extra>
          <n-text depth="3">去「采集源」登记一个频道并采集，再跑解析即可入库。</n-text>
        </template>
      </n-empty>

      <div v-else-if="viewMode === 'list'" class="list-rows mt">
        <MediaListRow v-for="item in items" :key="item.id" :item="item" />
      </div>
      <div v-else class="grid mt" :class="viewMode === 'card-sm' ? 'grid-sm' : 'grid-lg'">
        <PosterCard v-for="item in items" :key="item.id" :item="item" />
      </div>
    </n-spin>

    <n-pagination
      v-if="total > size"
      class="pager"
      :page="page"
      :page-size="size"
      :item-count="total"
      show-quick-jumper
      show-size-picker
      :page-sizes="[12, 30, 60, 90]"
      @update:page="changePage"
      @update:page-size="changeSize"
    />

    <transition name="fade">
      <n-button
        v-if="showBackTop"
        circle
        type="primary"
        class="back-top"
        aria-label="回到顶部"
        @click="scrollToTop"
      >
        <template #icon><n-icon><ArrowUpOutline /></n-icon></template>
      </n-button>
    </transition>
  </div>
</template>

<style scoped>
.toolbar {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 16px 18px;
  border-radius: var(--radius-lg);
  background: var(--surface-1);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--shadow-sm), var(--rim-highlight);
}
.toolbar-top {
  display: flex;
  align-items: center;
  gap: 12px;
}
.view-switch {
  flex: none;
  margin-left: auto;
}
.search {
  flex: 1;
  max-width: 520px;
}
.kbd-hint {
  padding: 1px 6px;
  border-radius: 5px;
  font-family: inherit;
  font-size: 11px;
  opacity: 0.55;
  border: 1px solid var(--border-hover);
  background: var(--surface-2);
}
.recent-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 12px;
}
.recent-label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  opacity: 0.55;
  margin-right: 2px;
}
.recent-chip {
  appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 9px;
  border-radius: 999px;
  border: 1px solid var(--border-subtle);
  background: var(--surface-2);
  color: inherit;
  font: inherit;
  cursor: pointer;
  opacity: 0.82;
  transition: opacity 0.15s var(--ease), border-color 0.15s var(--ease);
}
.recent-chip:hover {
  opacity: 1;
  border-color: var(--border-hover);
}
.recent-term {
  appearance: none;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  padding: 0;
  cursor: pointer;
}
.recent-del {
  appearance: none;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  padding: 0 2px;
  cursor: pointer;
  opacity: 0.55;
  font-size: 13px;
  line-height: 1;
}
.recent-del:hover {
  opacity: 1;
}
.recent-clear {
  appearance: none;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 11.5px;
  opacity: 0.48;
  cursor: pointer;
  padding: 2px 4px;
}
.recent-clear:hover {
  opacity: 0.9;
  color: var(--focus-ring);
}
.back-top {
  position: fixed;
  right: 24px;
  bottom: 28px;
  z-index: 15;
  box-shadow: 0 8px 24px var(--accent-glow);
}
.filters {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px 12px;
}
.pills {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.pill {
  flex: none;
  appearance: none;
  border: 1px solid var(--border-subtle);
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 13px;
  padding: 5px 13px;
  border-radius: 999px;
  cursor: pointer;
  opacity: 0.78;
  transition:
    opacity 0.15s var(--ease),
    transform 0.15s var(--ease),
    background 0.15s var(--ease),
    border-color 0.15s var(--ease);
}
.pill:hover {
  opacity: 1;
  border-color: var(--border-hover);
}
.pill-alt {
  opacity: 0.52;
  border-style: dashed;
}
.pill-alt:hover {
  opacity: 0.9;
}
.pill.active {
  opacity: 1;
  color: #fff;
  border-style: solid;
  border-color: transparent;
  background: var(--focus-ring);
}
.year-input {
  width: 100px;
}
.provider-select {
  width: 136px;
}
.quality-select {
  width: 112px;
}
.sort-select {
  width: 124px;
}
.filter-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  margin-left: 5px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  color: #fff;
  background: var(--focus-ring);
}
.more-filters {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px 12px;
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  border: 1px solid var(--border-subtle);
}
.non-video-pills {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.active-chips {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.active-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 9px;
  border-radius: 999px;
  border: 1px solid var(--accent-glow);
  background: var(--accent-soft);
  color: inherit;
  font-size: 12px;
  cursor: pointer;
  transition: opacity 0.15s var(--ease);
}
.active-chip:hover {
  opacity: 0.85;
}
.tags-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 12px;
  padding-top: 2px;
  border-top: 1px dashed var(--border-subtle);
}
.tag-chip {
  appearance: none;
  display: inline-flex;
  align-items: center;
  padding: 2px 9px;
  border-radius: 999px;
  border: 1px solid var(--border-subtle);
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
  opacity: 0.78;
  transition:
    opacity 0.15s var(--ease),
    border-color 0.15s var(--ease),
    background 0.15s var(--ease),
    color 0.15s var(--ease);
}
.tag-chip:hover {
  opacity: 1;
  border-color: var(--border-hover);
}
.tag-chip.active {
  opacity: 1;
  color: var(--focus-ring);
  background: var(--accent-soft);
  border-color: var(--focus-ring);
  font-weight: 500;
}
.clear-filters {
  flex: none;
}
.total {
  margin-left: auto;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.mt {
  margin-top: 20px;
}
.mt-lg {
  margin-top: 64px;
}
.error-content {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}
.grid {
  display: grid;
}
.grid-lg {
  grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
  gap: 18px;
}
.grid-sm {
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 12px;
}
.list-rows {
  display: flex;
  flex-direction: column;
}
.skeleton-poster {
  aspect-ratio: 2 / 3;
  width: 100%;
  border-radius: var(--radius-md);
}
.skeleton-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.skeleton-row {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 8px 10px;
}
.skeleton-thumb {
  flex: none;
  width: 44px;
  height: 56px;
  border-radius: var(--radius-sm);
}
.skeleton-lines {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.pager {
  margin-top: 28px;
  justify-content: center;
}

@media (min-width: 1024px) {
  .list-rows,
  .skeleton-list {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0 24px;
  }
}

@media (max-width: 640px) {
  .toolbar {
    padding: 12px;
  }
  .kbd-hint {
    display: none;
  }
  /* 窄屏单行横向滑动类型胶囊，避免筛选栏把首屏内容顶到屏幕下方 */
  .pills {
    width: 100%;
    flex-wrap: nowrap;
    overflow-x: auto;
    scrollbar-width: none;
    padding-bottom: 2px;
  }
  .pills::-webkit-scrollbar {
    display: none;
  }
}

@media (max-width: 480px) {
  .toolbar-top {
    align-items: stretch;
  }
  .search {
    min-width: 0;
  }
  .filters {
    gap: 10px;
  }
  .pill {
    min-height: 38px;
    padding-inline: 12px;
  }
  .year-input,
  .provider-select,
  .quality-select,
  .sort-select {
    flex: 1 1 110px;
    width: auto;
    min-width: 0;
  }
  .total {
    margin-left: 0;
  }
  .grid-lg,
  .grid-sm {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }
  .pager {
    margin-top: 20px;
  }
}
</style>
