/** 后端接口调用。用原生 fetch，不引第三方 HTTP 库。 */

import type {
  AdminJob,
  AuthConfig,
  CollectReport,
  DailyTrendPoint,
  MediaDetail,
  Page,
  ParseReport,
  PipelineStats,
  PopularTag,
  Provider,
  ProviderLimiterStatus,
  ProviderVerifyReport,
  RawDocument,
  RawDocumentSummary,
  Resource,
  ResourceDetail,
  Source,
  SourcePage,
  User,
  WorkDetail,
  WorkSort,
  WorkSummary,
} from './types'

const BASE = '/api/v1'

/** 后端返回的错误。保留状态码，调用方可据此区分 404 与 500。 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

type Params = Record<string, string | number | boolean | null | undefined>

function query(params?: Params): string {
  if (!params) return ''
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    // 空串也要跳过：keyword='' 传上去会被后端当成有关键词处理
    if (value === null || value === undefined || value === '') continue
    search.set(key, String(value))
  }
  const qs = search.toString()
  return qs ? `?${qs}` : ''
}

/**
 * 401 时要清掉本地镜像的登录态（例如会话过期），但这里不能直接 import
 * `./auth`——auth.ts 反过来要引这个文件的 `api`，会形成循环依赖。
 * 用回调注册的方式解耦：谁关心 401 谁自己订阅。
 */
let onUnauthorized: (() => void) | null = null

export function setUnauthorizedHandler(fn: () => void): void {
  onUnauthorized = fn
}

async function request<T>(path: string, init?: RequestInit & { params?: Params }): Promise<T> {
  const { params, ...rest } = init ?? {}
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(rest.headers as Record<string, string> | undefined),
  }

  // 「运维」区整体走会话 cookie 鉴权，同源请求默认就会带上，这里显式声明
  // 只是为了不依赖浏览器的默认值。
  const resp = await fetch(`${BASE}${path}${query(params)}`, {
    ...rest,
    headers,
    credentials: 'same-origin',
  })

  if (!resp.ok) {
    // FastAPI 的报错在 detail 里；它可能是字符串，也可能是校验错误数组
    let detail = `请求失败（HTTP ${resp.status}）`
    try {
      const body = await resp.json()
      if (typeof body.detail === 'string') detail = body.detail
      else if (Array.isArray(body.detail)) {
        detail = body.detail.map((e: { msg?: string }) => e.msg ?? '参数错误').join('；')
      }
    } catch {
      // 响应不是 JSON（网关错误页等），保留上面的兜底文案
    }
    if (resp.status === 401) onUnauthorized?.()
    throw new ApiError(resp.status, detail)
  }

  if (resp.status === 204) return undefined as T
  return (await resp.json()) as T
}

export interface WorkQuery extends Params {
  keyword?: string
  media_type?: string | null
  year?: number | null
  valid_only?: boolean
  provider?: string | null
  quality?: string | null
  tag?: string | null
  sort?: WorkSort
  page?: number
  size?: number
}

const STATIC_CACHE_TTL_MS = 5 * 60 * 1000
const staticCache = new Map<string, { expiresAt: number; promise: Promise<unknown> }>()

function cachedStatic<T>(key: string, loader: () => Promise<T>): Promise<T> {
  const now = Date.now()
  const hit = staticCache.get(key)
  if (hit && hit.expiresAt > now) {
    return hit.promise as Promise<T>
  }
  const promise = loader().catch((err) => {
    staticCache.delete(key)
    throw err
  })
  staticCache.set(key, { expiresAt: now + STATIC_CACHE_TTL_MS, promise })
  return promise
}

export const api = {
  // --- 账号 ---
  authConfig: () => request<AuthConfig>('/auth/config'),
  oidcConfig: () => request<{ enabled: boolean }>('/auth/oidc/config'),
  me: () => request<User | null>('/auth/me'),
  login: (username: string, password: string) =>
    request<User>('/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) }),
  logout: () => request<void>('/auth/logout', { method: 'POST' }),
  // 邀请码必填。后端对「不存在 / 已吊销 / 已过期 / 已用完」返回同一句 400 文案，
  // 别在前端按文案分支 —— 那等于把「这个码存不存在」的探测器搬到客户端。
  register: (username: string, password: string, inviteCode: string) =>
    request<User>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username, password, invite_code: inviteCode }),
    }),

  // --- 作品 ---
  // 列表与详情的主体都是 Work（一部剧，季是子层）。`/media/{id}` 留着是**季级**
  // 详情：某一季的资源太多、作品详情页给的那一把不够看时才用得上。
  listWorks: (params: WorkQuery, signal?: AbortSignal) =>
    request<Page<WorkSummary>>('/works', { params, signal }),
  popularTags: (limit = 20) =>
    cachedStatic(`popularTags:${limit}`, () =>
      request<PopularTag[]>('/works/tags', { params: { limit } }),
    ),
  getWork: (id: string, signal?: AbortSignal) => request<WorkDetail>(`/works/${id}`, { signal }),
  relatedWorks: (id: string, limit = 8, signal?: AbortSignal) =>
    request<WorkSummary[]>(`/works/${id}/related`, { params: { limit }, signal }),
  getMedia: (id: string, signal?: AbortSignal) => request<MediaDetail>(`/media/${id}`, { signal }),

  // --- 资源 ---
  listResources: (params: Params, signal?: AbortSignal) =>
    request<Page<Resource>>('/resources', { params, signal }),
  getResource: (id: string, signal?: AbortSignal) =>
    request<ResourceDetail>(`/resources/${id}`, { signal }),
  recheckResource: (id: string) =>
    request<ResourceDetail>(`/resources/${id}/recheck`, { method: 'POST' }),
  checkableProviders: () =>
    cachedStatic('checkableProviders', () => request<Provider[]>('/resources/providers/checkable')),
  providerLimiterStatus: (signal?: AbortSignal) =>
    request<Record<string, ProviderLimiterStatus>>('/resources/providers/status', { signal }),
  verifyProvider: (provider: Provider) =>
    request<ProviderVerifyReport>(`/resources/providers/${provider}/verify`, { method: 'POST' }),

  // --- 统计 ---
  getStats: (refresh = false, signal?: AbortSignal) =>
    request<PipelineStats>('/stats', {
      params: refresh ? { refresh: true } : undefined,
      signal,
    }),
  getProviderStats: (refresh = false, signal?: AbortSignal) =>
    request<Record<string, Record<string, number>>>('/stats/providers', {
      params: refresh ? { refresh: true } : undefined,
      signal,
    }),
  getDailyTrends: (days = 7, refresh = false, signal?: AbortSignal) =>
    request<DailyTrendPoint[]>('/stats/trends', {
      params: { days, ...(refresh ? { refresh: true } : {}) },
      signal,
    }),

  // --- 异步运维任务 ---
  listJobs: (signal?: AbortSignal) => request<AdminJob[]>('/jobs', { signal }),
  getJob: (id: string, signal?: AbortSignal) => request<AdminJob>(`/jobs/${id}`, { signal }),
  clearFinishedJobs: () => request<{ cleared: number }>('/jobs', { method: 'DELETE' }),
  submitCollectJob: (sourceId: string) =>
    request<AdminJob>(`/jobs/sources/${sourceId}/collect`, { method: 'POST' }),
  submitParseJob: (sourceId: string) =>
    request<AdminJob>(`/jobs/sources/${sourceId}/parse`, { method: 'POST' }),
  submitVerifyJob: (provider: Provider) =>
    request<AdminJob>(`/jobs/providers/${provider}/verify`, { method: 'POST' }),
  submitEnrichJob: (limit = 50) =>
    request<AdminJob>('/jobs/works/enrich', { method: 'POST', params: { limit } }),
  submitReconcileCountersJob: () =>
    request<AdminJob>('/jobs/db/reconcile-counters', { method: 'POST' }),

  // --- 采集源 ---
  listSources: (params?: Params, signal?: AbortSignal) =>
    request<SourcePage>('/sources', { params, signal }),
  supportedSourceTypes: () =>
    cachedStatic('supportedSourceTypes', () => request<string[]>('/sources/supported')),
  createSource: (payload: Record<string, unknown>) =>
    request<Source>('/sources', { method: 'POST', body: JSON.stringify(payload) }),
  updateSource: (id: string, payload: Record<string, unknown>) =>
    request<Source>(`/sources/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteSource: (id: string) => request<void>(`/sources/${id}`, { method: 'DELETE' }),
  resetSourceCursor: (id: string) =>
    request<void>(`/sources/${id}/reset-cursor`, { method: 'POST' }),
  resetSourceParse: (id: string) =>
    request<number>(`/sources/${id}/reset-parse`, { method: 'POST' }),
  collectSource: (id: string) =>
    request<CollectReport>(`/sources/${id}/collect`, { method: 'POST' }),
  parseSource: (id: string) => request<ParseReport>(`/sources/${id}/parse`, { method: 'POST' }),

  // --- 原始文本 ---
  listRaw: (params: Params, signal?: AbortSignal) =>
    request<Page<RawDocumentSummary>>('/raw', { params, signal }),
  getRaw: (id: string) => request<RawDocument>(`/raw/${id}`),
  createRaw: (payload: Record<string, unknown>) =>
    request<unknown>('/raw', { method: 'POST', body: JSON.stringify(payload) }),
  reparseRaw: (id: string) => request<RawDocument>(`/raw/${id}/reparse`, { method: 'POST' }),
}
