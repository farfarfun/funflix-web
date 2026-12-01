/** 枚举的中文标签与配色。后端返回的是英文字面值，展示层统一在这里翻译。 */

import {
  BookOutline,
  CubeOutline,
  EarthOutline,
  FilmOutline,
  HelpCircleOutline,
  ImagesOutline,
  MicOutline,
  SparklesOutline,
  TvOutline,
} from '@vicons/ionicons5'
import type { Component } from 'vue'

import type { CheckStatus, MediaType, ParseStatus, Provider, Quality, SourceType } from '@/api/types'

type NTagType = 'default' | 'success' | 'info' | 'warning' | 'error'

/**
 * 类型标签。键的顺序就是筛选栏里胶囊的顺序 —— 影视类型在前，
 * 非影视（小说/漫画/其他）排在最后：它们默认不进搜索结果，
 * 点一下才查得到（见 `api/types.ts` 的 `MediaType`）。
 */
export const MEDIA_TYPE_LABEL: Record<MediaType, string> = {
  movie: '电影',
  tv: '剧集',
  anime: '动漫',
  variety: '综艺',
  documentary: '纪录片',
  unknown: '未知',
  book: '小说',
  comic: '漫画',
  other: '其他',
}

/** 非影视类型：默认不出现在结果里，筛选栏里要跟影视类型区分开。 */
export const NON_VIDEO_MEDIA_TYPES: readonly MediaType[] = ['book', 'comic', 'other']

/** 按作品类型给卡片/详情页一条强调色，扫一眼就能分辨电影/剧集/动漫……浅深色主题共用同一套，都是中高饱和度色，两边对比度都够。 */
export const MEDIA_TYPE_COLOR: Record<MediaType, string> = {
  movie: '#6d5ef8',
  tv: '#2b7fff',
  anime: '#e0529c',
  variety: '#d68f00',
  documentary: '#18a058',
  unknown: '#9095a3',
  book: '#8d6e63',
  comic: '#ff7043',
  other: '#78909c',
}

/** 没有封面图时，卡片/详情页拿它顶上去——总比空白或一格纯色好认。 */
export const MEDIA_TYPE_ICON: Record<MediaType, Component> = {
  movie: FilmOutline,
  tv: TvOutline,
  anime: SparklesOutline,
  variety: MicOutline,
  documentary: EarthOutline,
  unknown: HelpCircleOutline,
  book: BookOutline,
  comic: ImagesOutline,
  other: CubeOutline,
}

export const PROVIDER_LABEL: Record<Provider, string> = {
  quark: '夸克',
  uc: 'UC',
  alipan: '阿里云盘',
  baidu: '百度网盘',
  pan115: '115',
  pan123: '123云盘',
  mobile139: '移动云盘',
  guangya: '光雅网盘',
  ctfile: '城通网盘',
  lanzou: '蓝奏云',
  tianyi: '天翼云盘',
  xunlei: '迅雷',
  magnet: '磁力',
  ed2k: '电驴',
  other: '其他',
}

/** 各网盘品牌色，贴近它们的实际视觉识别色，扫资源表时一眼分辨来源。 */
export const PROVIDER_COLOR: Record<Provider, string> = {
  quark: '#6d5ef8',
  uc: '#ff8a00',
  alipan: '#2b7fff',
  baidu: '#2468f2',
  pan115: '#00a3ff',
  pan123: '#00c48c',
  mobile139: '#0b8fff',
  guangya: '#8a2be2',
  ctfile: '#16a085',
  lanzou: '#00c2a8',
  tianyi: '#d6336c',
  xunlei: '#2e8b57',
  magnet: '#9095a3',
  ed2k: '#607d8b',
  other: '#9095a3',
}

export const QUALITY_LABEL: Record<Quality, string> = {
  '4k': '4K',
  '1080p': '1080P',
  '720p': '720P',
  sd: '标清',
  unknown: '未知',
}

export const CHECK_STATUS_LABEL: Record<CheckStatus, string> = {
  unchecked: '未校验',
  checking: '校验中',
  valid: '有效',
  invalid: '失效',
  need_password: '需提取码',
  rate_limited: '被限流',
  unsupported: '不支持校验',
  error: '校验出错',
}

export const CHECK_STATUS_TYPE: Record<CheckStatus, NTagType> = {
  unchecked: 'default',
  checking: 'info',
  valid: 'success',
  invalid: 'error',
  need_password: 'warning',
  rate_limited: 'warning',
  unsupported: 'default',
  error: 'error',
}

/** 与上面的语义类型一一对应的十六进制色，供进度条这类不能直接吃 n-tag type 的地方用。 */
export const CHECK_STATUS_COLOR: Record<CheckStatus, string> = {
  unchecked: '#9095a3',
  checking: '#2080f0',
  valid: '#18a058',
  invalid: '#d03050',
  need_password: '#f0a020',
  rate_limited: '#f0a020',
  unsupported: '#9095a3',
  error: '#d03050',
}

export const PARSE_STATUS_LABEL: Record<ParseStatus, string> = {
  pending: '待解析',
  running: '解析中',
  done: '已解析',
  failed: '解析失败',
  skipped: '已跳过',
}

export const PARSE_STATUS_TYPE: Record<ParseStatus, NTagType> = {
  pending: 'default',
  running: 'info',
  done: 'success',
  failed: 'error',
  skipped: 'warning',
}

export const PARSE_STATUS_COLOR: Record<ParseStatus, string> = {
  pending: '#9095a3',
  running: '#2080f0',
  done: '#18a058',
  failed: '#d03050',
  skipped: '#f0a020',
}

export const SOURCE_TYPE_LABEL: Record<SourceType, string> = {
  telegram: 'Telegram',
  tencent_docs: '腾讯智能表格',
  tencent_doc: '腾讯文档',
  kdocs: '金山文档',
  weibo: '微博',
  forum: '论坛',
  web: '网页',
  rss: 'RSS',
  manual: '手工',
  api: 'API',
  unknown: '未知',
}

/**
 * 季号的展示名。
 *
 * 0 是后端的「无季概念」哨兵（电影、单季剧、综艺，见 `models/media.py` 的
 * `NO_SEASON`），渲染成「第 0 季」会让一部电影看起来缺了正片。
 */
export function seasonLabel(season: number): string {
  return season === 0 ? '正片' : `第 ${season} 季`
}

/** 枚举选项转成 naive-ui 的 options，并在最前面加一个「全部」。 */
export function toOptions<T extends string>(
  labels: Record<T, string>,
): { label: string; value: T }[] {
  return (Object.keys(labels) as T[]).map((value) => ({ label: labels[value], value }))
}

export function formatSize(bytes: number | null): string {
  if (bytes === null || bytes <= 0) return '-'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value.toFixed(value >= 10 || unit === 0 ? 0 : 1)} ${units[unit]}`
}

export function formatTime(iso: string | null): string {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  // 后端一律返回 UTC-aware 时间，这里按浏览器本地时区展示
  return d.toLocaleString('zh-CN', { hour12: false })
}

/** UUID 太长，列表窄列里放不下完整值。UUIDv7 前 48 位是时间戳，同批入库的行
 * 前几位几乎相同，取不到辨识度；末尾才是随机位，取末 8 位当短标识。 */
export function shortId(id: string): string {
  return id.slice(-8)
}

const SAFE_HTTP_SCHEMES = new Set(['http:', 'https:'])
const SAFE_P2P_PREFIX_RE = /^(?:magnet:|ed2k:\/\/|thunder:\/\/)/i

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code < 32 || code === 127) return true
  }
  return false
}

/** 校验外链协议，拦截 javascript:/data: 等危险 URI，防存储型 XSS（兼容含 `|` 的 ed2k 链接）。 */
export function safeHref(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined
  const trimmed = raw.trim()
  if (!trimmed || hasControlChar(trimmed)) return undefined
  if (SAFE_P2P_PREFIX_RE.test(trimmed)) return trimmed
  try {
    const parsed = new URL(trimmed)
    return SAFE_HTTP_SCHEMES.has(parsed.protocol.toLowerCase()) ? trimmed : undefined
  } catch {
    return undefined
  }
}

/** 相对时间，列表里比绝对时间好扫。 */
export function fromNow(iso: string | null): string {
  if (!iso) return '-'
  const d = new Date(iso).getTime()
  if (Number.isNaN(d)) return iso
  const seconds = Math.round((Date.now() - d) / 1000)
  if (seconds < 0) return formatTime(iso)
  if (seconds < 60) return '刚刚'
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分钟前`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} 小时前`
  if (seconds < 2592000) return `${Math.floor(seconds / 86400)} 天前`
  return formatTime(iso)
}
