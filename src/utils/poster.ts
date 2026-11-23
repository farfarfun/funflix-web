/**
 * 无封面作品的生成式排版封面样式。
 *
 * 按作品 ID 与类型确定性派生协调的双色柔光渐变，让没有海报图的作品在卡片墙和详情 Hero
 * 中依然具有电影海报般的视觉辨识度，而不是千篇一律的灰白占位图标。
 */

import type { MediaType } from '@/api/types'
import { MEDIA_TYPE_COLOR } from '@/utils/display'

const PALETTES: readonly [string, string, string][] = [
  ['#4f46e5', '#1e1b4b', '#818cf8'],
  ['#2563eb', '#0f172a', '#60a5fa'],
  ['#7c3aed', '#1f1235', '#c084fc'],
  ['#db2777', '#2c0f22', '#f472b6'],
  ['#0d9488', '#082524', '#2dd4bf'],
  ['#d97706', '#261708', '#fbbf24'],
  ['#059669', '#072219', '#34d399'],
  ['#e11d48', '#2a0b15', '#fb7185'],
]

function hashSeed(seed: string): number {
  let h = 2166136261
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export function posterBackdropStyle(id: string, mediaType: MediaType): Record<string, string> {
  const idx = hashSeed(id) % PALETTES.length
  const [c1, c2, glow] = PALETTES[idx]!
  const accent = MEDIA_TYPE_COLOR[mediaType] ?? c1
  return {
    background: [
      `radial-gradient(circle at 18% 18%, ${accent}52 0%, transparent 56%)`,
      `radial-gradient(circle at 86% 78%, ${glow}38 0%, transparent 54%)`,
      `linear-gradient(155deg, ${c1}55 0%, ${c2}ee 100%)`,
    ].join(', '),
  }
}

/** 提取适合海报水印展示的简短字标（中文取前 2 字，英文取首词或前 3 字母）。 */
export function posterMonogram(title: string): string {
  const cleaned = title.trim()
  if (!cleaned) return 'F'
  if (/^[\u4e00-\u9fff]/.test(cleaned)) {
    return cleaned.slice(0, 2)
  }
  const word = cleaned.split(/\s+/)[0] ?? cleaned
  return word.slice(0, 4).toUpperCase()
}
