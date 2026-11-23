import { describe, expect, it } from 'vitest'

import { usePagedList } from './usePagedList'

describe('usePagedList', () => {
  it('取消前一次在途请求并忽略其晚到响应或 AbortError', async () => {
    const signals: AbortSignal[] = []
    let resolveSecond!: (val: { items: string[]; total: number; page: number; size: number }) => void

    const list = usePagedList<string>((page, size, signal) => {
      signals.push(signal)
      if (signals.length === 1) {
        return new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            reject(new DOMException('aborted', 'AbortError'))
          })
        })
      }
      return new Promise((resolve) => {
        resolveSecond = resolve
        void page
        void size
      })
    }, 10)

    const p1 = list.refresh()
    const p2 = list.refresh()

    expect(signals).toHaveLength(2)
    expect(signals[0]!.aborted).toBe(true)
    expect(signals[1]!.aborted).toBe(false)

    resolveSecond({ items: ['latest'], total: 1, page: 1, size: 10 })
    await Promise.all([p1, p2])

    expect(list.items.value).toEqual(['latest'])
    expect(list.total.value).toBe(1)
    expect(list.error.value).toBeNull()
    expect(list.loading.value).toBe(false)
  })
})
