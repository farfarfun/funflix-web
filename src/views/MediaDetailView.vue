<script setup lang="ts">
import {
  ArrowBackOutline,
  CloudDownloadOutline,
  CopyOutline,
  OpenOutline,
  ShareSocialOutline,
  SparklesOutline,
} from '@vicons/ionicons5'
import { useMessage } from 'naive-ui'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'

import { isAdmin } from '@/api/auth'
import { api, ApiError } from '@/api/client'
import type { Provider, Quality, Resource, SeasonDetail, WorkDetail, WorkSummary } from '@/api/types'
import PosterCard from '@/components/PosterCard.vue'
import ResourceTable from '@/components/ResourceTable.vue'
import { pageHeading } from '@/composables/usePageHeading'
import {
  formatTime,
  MEDIA_TYPE_COLOR,
  MEDIA_TYPE_ICON,
  MEDIA_TYPE_LABEL,
  PROVIDER_LABEL,
  QUALITY_LABEL,
  seasonLabel,
} from '@/utils/display'
import { posterBackdropStyle, posterMonogram } from '@/utils/poster'
import { storageGet, storageSet } from '@/utils/storage'

const route = useRoute()
const router = useRouter()
const message = useMessage()

const media = ref<WorkDetail | null>(null)
const related = ref<WorkSummary[]>([])
const loading = ref(false)
const error = ref<string | null>(null)
const missing = ref(false)
const posterBroken = ref(false)
const expandingSeasonIds = ref(new Set<string>())
const expandedSeasonIds = ref(new Set<string>())

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
let latestToken = 0

function goBack() {
  // 优先沿浏览器历史栈回退，保留列表页 URL 里的搜索词、筛选条件与页码
  if (typeof window !== 'undefined' && window.history.state?.back) {
    router.back()
  } else {
    void router.push({ name: 'media' })
  }
}

function truncated(season: SeasonDetail): boolean {
  return season.resources.length < season.resource_count
}

function canExpandSeason(season: SeasonDetail): boolean {
  return truncated(season) && !expandedSeasonIds.value.has(season.id)
}

async function expandSeason(season: SeasonDetail) {
  if (expandingSeasonIds.value.has(season.id)) return
  const nextLoading = new Set(expandingSeasonIds.value).add(season.id)
  expandingSeasonIds.value = nextLoading
  try {
    const full = await api.getMedia(season.id)
    if (!media.value) return
    const target = media.value.seasons.find((s) => s.id === season.id)
    if (target) {
      target.resources = full.resources
      expandedSeasonIds.value = new Set(expandedSeasonIds.value).add(season.id)
    }
  } catch (e) {
    message.error(e instanceof Error ? e.message : '加载更多资源失败')
  } finally {
    const next = new Set(expandingSeasonIds.value)
    next.delete(season.id)
    expandingSeasonIds.value = next
  }
}

const PREF_PROVIDER_KEY = 'funflix.preferredProvider'
const storedPrefProvider = storageGet(PREF_PROVIDER_KEY)
const preferredProvider = ref<Provider | null>(
  storedPrefProvider && storedPrefProvider in PROVIDER_LABEL
    ? (storedPrefProvider as Provider)
    : null,
)

function rememberProvider(p: Provider) {
  preferredProvider.value = p
  storageSet(PREF_PROVIDER_KEY, p)
}

const QUALITY_SCORE: Record<Quality, number> = {
  '4k': 40,
  '1080p': 30,
  '720p': 20,
  sd: 10,
  unknown: 0,
}

/** 综合有效性、用户偏好网盘与画质打分，挑选 Hero 区一键复制的最佳推荐资源。 */
const bestResource = computed<Resource | null>(() => {
  if (!media.value) return null
  let best: Resource | null = null
  let bestScore = -1
  for (const s of media.value.seasons) {
    for (const r of s.resources) {
      if (r.check_status === 'invalid') continue
      let score = QUALITY_SCORE[r.quality]
      if (r.check_status === 'valid') score += 1000
      else if (r.check_status === 'unchecked' || r.check_status === 'need_password') score += 200
      if (preferredProvider.value && r.provider === preferredProvider.value) score += 200
      if (score > bestScore) {
        bestScore = score
        best = r
      }
    }
  }
  return best
})

const bestResourceLabel = computed(() => {
  const r = bestResource.value
  if (!r) return ''
  const qualityPart = r.quality !== 'unknown' ? ` ${QUALITY_LABEL[r.quality]}` : ''
  return `复制推荐 ${PROVIDER_LABEL[r.provider]}${qualityPart} 链接`
})

async function copyBestResource() {
  const r = bestResource.value
  if (!r) return
  rememberProvider(r.provider)
  const text = r.passcode ? `${r.url} 提取码：${r.passcode}` : r.url
  try {
    await navigator.clipboard.writeText(text)
    message.success(`已复制 ${PROVIDER_LABEL[r.provider]} 链接${r.passcode ? '与提取码' : ''}`)
  } catch {
    message.warning('当前环境不允许自动复制，请手动选中链接')
  }
}

async function copyShareUrl() {
  try {
    await navigator.clipboard.writeText(window.location.href)
    message.success('详情页链接已复制')
  } catch {
    message.warning('当前环境不允许自动复制，请手动复制地址栏链接')
  }
}

const externalLinks = computed<{ label: string; url: string }[]>(() => {
  const m = media.value
  if (!m) return []
  const out: { label: string; url: string }[] = []
  if (m.douban_id) {
    out.push({ label: '豆瓣', url: `https://movie.douban.com/subject/${encodeURIComponent(m.douban_id)}/` })
  }
  if (m.imdb_id) {
    out.push({ label: 'IMDb', url: `https://www.imdb.com/title/${encodeURIComponent(m.imdb_id)}/` })
  }
  if (m.tmdb_id) {
    const kind = m.media_type === 'movie' ? 'movie' : 'tv'
    out.push({ label: 'TMDB', url: `https://www.themoviedb.org/${kind}/${m.tmdb_id}` })
  }
  return out
})

const hasPoster = computed(() => Boolean(media.value?.poster_url) && !posterBroken.value)
const heroFallbackStyle = computed(() =>
  media.value ? posterBackdropStyle(media.value.id, media.value.media_type) : undefined,
)

let loadController: AbortController | null = null

async function load() {
  const token = ++latestToken
  loadController?.abort()
  const controller = new AbortController()
  loadController = controller
  const id = String(route.params.id)
  pageHeading.value = null
  if (!UUID_RE.test(id)) {
    media.value = null
    related.value = []
    missing.value = false
    loading.value = false
    error.value = '无效的作品 ID'
    return
  }
  loading.value = true
  error.value = null
  missing.value = false
  posterBroken.value = false
  related.value = []
  expandedSeasonIds.value = new Set()
  try {
    // 作品详情与相关推荐并行发出，省掉一次串行 RTT；相关推荐失败静默降级
    const relatedPromise = api
      .relatedWorks(id, 8, controller.signal)
      .then((items) => {
        if (token === latestToken) related.value = items
      })
      .catch(() => {
        // 相关推荐非核心路径，静默忽略
      })
    const data = await api.getWork(id, controller.signal)
    if (token !== latestToken) return
    media.value = data
    pageHeading.value = data.title
    document.title = `${data.title} · funflix`
    void relatedPromise
  } catch (e) {
    if (token !== latestToken || (e instanceof DOMException && e.name === 'AbortError')) return
    media.value = null
    if (e instanceof ApiError && e.status === 404) missing.value = true
    else error.value = e instanceof Error ? e.message : String(e)
  } finally {
    if (token === latestToken) loading.value = false
  }
}

onMounted(load)
watch(() => route.params.id, load)
onUnmounted(() => {
  latestToken += 1
  loadController?.abort()
  pageHeading.value = null
})
</script>

<template>
  <div class="page">
    <div class="top-bar">
      <n-button text @click="goBack">
        <template #icon><n-icon><ArrowBackOutline /></n-icon></template>
        返回列表
      </n-button>
      <n-button v-if="media" size="tiny" quaternary @click="copyShareUrl">
        <template #icon><n-icon><ShareSocialOutline /></n-icon></template>
        复制分享链接
      </n-button>
    </div>

    <n-alert v-if="error" type="error">
      <n-space align="center" justify="space-between">
        <span>{{ error }}</span>
        <n-button size="tiny" secondary @click="load">重试</n-button>
      </n-space>
    </n-alert>
    <n-result v-else-if="missing" status="404" title="作品不存在" description="它可能已被删除">
      <template #footer>
        <n-button @click="$router.push({ name: 'media' })">回到检索</n-button>
      </template>
    </n-result>

    <n-spin v-else :show="loading">
      <template v-if="media">
        <div class="hero" :style="hasPoster ? undefined : heroFallbackStyle">
          <img
            v-if="hasPoster"
            class="hero-bg"
            :src="media.poster_url!"
            alt=""
            @error="posterBroken = true"
          />
          <div class="hero-scrim" />
          <div class="hero-content">
            <div class="hero-poster" :style="hasPoster ? undefined : heroFallbackStyle">
              <img v-if="hasPoster" :src="media.poster_url!" :alt="media.title" />
              <div v-else class="hero-poster-typo" aria-hidden="true">
                <n-icon :size="22" color="rgba(255, 255, 255, 0.8)">
                  <component :is="MEDIA_TYPE_ICON[media.media_type]" />
                </n-icon>
                <span>{{ posterMonogram(media.title) }}</span>
              </div>
            </div>
            <div class="hero-info">
              <h1 class="hero-title">{{ media.title }}</h1>
              <div v-if="media.original_title" class="hero-subtitle">
                {{ media.original_title }}
              </div>
              <div class="hero-tags">
                <RouterLink
                  :to="{ name: 'media', query: { type: media.media_type } }"
                  class="tag tag-type tag-link"
                  :style="{ background: MEDIA_TYPE_COLOR[media.media_type] }"
                >
                  {{ MEDIA_TYPE_LABEL[media.media_type] }}
                </RouterLink>
                <RouterLink
                  v-if="media.year"
                  :to="{ name: 'media', query: { year: String(media.year) } }"
                  class="tag tag-link"
                >
                  {{ media.year }}
                </RouterLink>
                <RouterLink
                  v-for="t in media.tags"
                  :key="t.id"
                  :to="{ name: 'media', query: { tag: t.name } }"
                  class="tag tag-link"
                >
                  {{ t.name }}
                </RouterLink>
              </div>
              <div class="hero-actions">
                <div class="hero-summary">
                  <span v-if="media.season_count > 1">{{ media.season_count }} 季 · </span>
                  {{ media.resource_count }} 条资源
                  <span v-if="media.valid_resource_count > 0" class="hero-valid">
                    · {{ media.valid_resource_count }} 条可用
                  </span>
                </div>
                <n-button
                  v-if="bestResource"
                  type="primary"
                  size="small"
                  class="hero-cta"
                  @click="copyBestResource"
                >
                  <template #icon><n-icon><CopyOutline /></n-icon></template>
                  {{ bestResourceLabel }}
                </n-button>
                <a
                  v-for="ext in externalLinks"
                  :key="ext.label"
                  :href="ext.url"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="ext-link"
                >
                  {{ ext.label }}
                  <n-icon :size="12"><OpenOutline /></n-icon>
                </a>
              </div>
            </div>
          </div>
        </div>

        <n-card v-if="media.overview" size="small" title="简介" class="mt">
          <p class="overview-text">{{ media.overview }}</p>
        </n-card>

        <!-- 核心动线前置：网盘资源紧跟 Hero 与简介，无需先滚过技术元数据 -->
        <n-card v-if="media.seasons.length === 1" size="small" class="mt">
          <template #header>
            <n-space align="center" :size="8">
              <n-icon size="16" color="#18a058"><CloudDownloadOutline /></n-icon>
              <span>网盘资源</span>
              <n-text depth="3" class="count">{{ media.seasons[0]!.resource_count }} 条</n-text>
            </n-space>
          </template>
          <ResourceTable
            :key="media.seasons[0]!.id"
            :resources="media.seasons[0]!.resources"
            :preferred-provider="preferredProvider"
            @copy="(r) => rememberProvider(r.provider)"
          />
          <div v-if="truncated(media.seasons[0]!)" class="truncated-bar">
            <n-text depth="3" class="truncated">
              当前展示 {{ media.seasons[0]!.resources.length }} / {{ media.seasons[0]!.resource_count }} 条
            </n-text>
            <n-button
              v-if="canExpandSeason(media.seasons[0]!)"
              size="tiny"
              secondary
              :loading="expandingSeasonIds.has(media.seasons[0]!.id)"
              @click="expandSeason(media.seasons[0]!)"
            >
              加载更多（最多 200 条）
            </n-button>
          </div>
        </n-card>

        <n-card v-else-if="media.seasons.length > 1" size="small" class="mt">
          <template #header>
            <n-space align="center" :size="8">
              <n-icon size="16" color="#18a058"><CloudDownloadOutline /></n-icon>
              <span>分季资源</span>
              <n-text depth="3" class="count">
                {{ media.season_count }} 季 / {{ media.resource_count }} 条
              </n-text>
            </n-space>
          </template>
          <n-collapse accordion display-directive="if" :default-expanded-names="[media.seasons[0]!.id]">
            <n-collapse-item v-for="s in media.seasons" :key="s.id" :name="s.id">
              <template #header>
                <div class="season-head">
                  <strong>{{ seasonLabel(s.season) }}</strong>
                  <n-text depth="3" class="count">
                    {{ s.resource_count }} 条<template v-if="s.valid_resource_count > 0">
                      · {{ s.valid_resource_count }} 可用</template
                    >
                  </n-text>
                </div>
              </template>
              <ResourceTable
                :key="s.id"
                :resources="s.resources"
                :preferred-provider="preferredProvider"
                @copy="(r) => rememberProvider(r.provider)"
              />
              <div v-if="truncated(s)" class="truncated-bar">
                <n-text depth="3" class="truncated">
                  当前展示 {{ s.resources.length }} / {{ s.resource_count }} 条
                </n-text>
                <n-button
                  v-if="canExpandSeason(s)"
                  size="tiny"
                  secondary
                  :loading="expandingSeasonIds.has(s.id)"
                  @click="expandSeason(s)"
                >
                  加载更多（最多 200 条）
                </n-button>
              </div>
            </n-collapse-item>
          </n-collapse>
        </n-card>

        <n-empty v-else description="这部作品下还没有资源" class="mt" />

        <!-- 别名与技术元信息收到底部折叠区，普通用户不被 norm_key 等字段干扰 -->
        <n-card size="small" class="mt meta-card">
          <n-collapse :default-expanded-names="isAdmin ? ['meta'] : []">
            <n-collapse-item title="作品信息与元数据" name="meta">
              <n-descriptions bordered size="small" :column="2" label-placement="left">
                <n-descriptions-item label="原名">
                  {{ media.original_title ?? '-' }}
                </n-descriptions-item>
                <n-descriptions-item label="别名">
                  {{ media.aliases.length ? media.aliases.join('、') : '-' }}
                </n-descriptions-item>
                <n-descriptions-item label="季数">{{ media.season_count }}</n-descriptions-item>
                <n-descriptions-item label="资源数">
                  {{ media.resource_count }} 条（{{ media.valid_resource_count }} 条可用）
                </n-descriptions-item>
                <n-descriptions-item v-if="isAdmin" label="归一键">
                  <n-text code>{{ media.norm_key }}</n-text>
                </n-descriptions-item>
                <n-descriptions-item label="入库时间">
                  {{ formatTime(media.created_at) }}
                </n-descriptions-item>
                <n-descriptions-item label="更新时间">
                  {{ formatTime(media.updated_at) }}
                </n-descriptions-item>
              </n-descriptions>
            </n-collapse-item>
          </n-collapse>
        </n-card>

        <n-card v-if="related.length > 0" size="small" class="mt">
          <template #header>
            <n-space align="center" :size="8">
              <n-icon size="16" color="#6d5ef8"><SparklesOutline /></n-icon>
              <span>相关推荐</span>
            </n-space>
          </template>
          <div class="related-grid">
            <PosterCard v-for="item in related" :key="item.id" :item="item" />
          </div>
        </n-card>
      </template>
    </n-spin>
  </div>
</template>

<style scoped>
.top-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}
.hero {
  position: relative;
  border-radius: var(--radius-lg);
  overflow: hidden;
  min-height: 260px;
  display: flex;
  align-items: flex-end;
  background-color: var(--poster-surface);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--shadow-md), var(--rim-highlight);
}
.hero-bg {
  position: absolute;
  inset: -24px;
  width: calc(100% + 48px);
  height: calc(100% + 48px);
  object-fit: cover;
  filter: blur(36px) brightness(0.82);
  transform: scale(1.08);
}
.hero-scrim {
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, transparent 0%, var(--scrim-soft) 42%, var(--scrim-strong) 100%);
}
.hero-content {
  position: relative;
  z-index: 1;
  width: 100%;
  display: flex;
  align-items: flex-end;
  gap: 22px;
  padding: 24px;
  color: #fff;
}
.hero-poster {
  flex: none;
  width: 112px;
  aspect-ratio: 2 / 3;
  border-radius: var(--radius-sm);
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.16);
  box-shadow: var(--shadow-lg);
  background: rgba(255, 255, 255, 0.1);
  display: flex;
  align-items: center;
  justify-content: center;
}
.hero-poster img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.hero-poster-typo {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  color: rgba(255, 255, 255, 0.9);
  font-size: 20px;
  font-weight: 800;
  letter-spacing: 0.05em;
}
.hero-info {
  flex: 1;
  min-width: 0;
  padding-bottom: 2px;
}
.hero-title {
  margin: 0 0 6px;
  font-size: 26px;
  line-height: 1.3;
  text-shadow: 0 2px 10px rgba(0, 0, 0, 0.45);
}
.hero-subtitle {
  margin-bottom: 10px;
  font-size: 13px;
  opacity: 0.72;
}
.hero-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 12px;
}
.tag {
  font-size: 12px;
  padding: 2px 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.18);
  backdrop-filter: blur(4px);
}
.tag-link {
  color: inherit;
  text-decoration: none;
  transition: background 0.15s var(--ease), transform 0.15s var(--ease);
}
.tag-link:hover {
  background: rgba(255, 255, 255, 0.3);
  transform: translateY(-1px);
}
.tag-type {
  font-weight: 600;
  color: #fff;
}
.tag-type:hover {
  filter: brightness(1.08);
}
.hero-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px 16px;
}
.hero-summary {
  font-size: 13px;
  opacity: 0.88;
  font-variant-numeric: tabular-nums;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.4);
}
.hero-valid {
  color: #63e2b7;
  font-weight: 600;
}
.hero-cta {
  box-shadow: 0 4px 16px var(--accent-glow);
}
.ext-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 12px;
  color: rgba(255, 255, 255, 0.9);
  background: rgba(255, 255, 255, 0.14);
  border: 1px solid rgba(255, 255, 255, 0.22);
  text-decoration: none;
  backdrop-filter: blur(6px);
  transition: background 0.15s var(--ease), transform 0.15s var(--ease);
}
.ext-link:hover {
  background: rgba(255, 255, 255, 0.26);
  transform: translateY(-1px);
}
.related-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  gap: 14px;
}
.overview-text {
  margin: 0;
  line-height: 1.7;
}
.mt {
  margin-top: 16px;
}
.count {
  font-size: 12px;
  font-weight: 400;
  font-variant-numeric: tabular-nums;
}
.season-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
}
.truncated-bar {
  margin-top: 12px;
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.truncated {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

@media (max-width: 640px) {
  .hero {
    min-height: 0;
  }
  .hero-content {
    align-items: flex-end;
    gap: 16px;
    padding: 20px 16px;
  }
  .hero-poster {
    width: 88px;
  }
  .hero-title {
    font-size: 21px;
  }
  :deep(.n-descriptions-table),
  :deep(.n-descriptions-table tbody) {
    display: block;
    width: 100%;
  }
  :deep(.n-descriptions-table-row) {
    display: grid;
    grid-template-columns: 84px minmax(0, 1fr);
  }
  :deep(.n-descriptions-table-header),
  :deep(.n-descriptions-table-content) {
    min-width: 0;
  }
}
</style>
