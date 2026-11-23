import { describe, expect, it } from 'vitest'

import { posterBackdropStyle, posterMonogram } from './poster'

describe('poster utilities', () => {
  it('为同一作品确定性生成一致的渐变背景', () => {
    const a = posterBackdropStyle('01950000-0000-7000-8000-000000000001', 'movie')
    const b = posterBackdropStyle('01950000-0000-7000-8000-000000000001', 'movie')
    expect(a).toEqual(b)
    expect(a.background).toContain('radial-gradient')
    expect(a.background).toContain('linear-gradient')
  })

  it('中文取前两字、英文取首词前四字母作为水印字标', () => {
    expect(posterMonogram('大主宰')).toBe('大主')
    expect(posterMonogram('Dune Part Two')).toBe('DUNE')
    expect(posterMonogram('   ')).toBe('F')
  })
})
