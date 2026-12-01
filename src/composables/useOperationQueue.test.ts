import { describe, expect, it, vi } from 'vitest'

import { useOperationQueue } from './useOperationQueue'

describe('useOperationQueue', () => {
  it('同目标串行执行、不同目标并发、完成后触发 onSettled', async () => {
    const order: string[] = []
    const settled = vi.fn()
    const { enqueue } = useOperationQueue({
      maxConcurrency: 2,
      onSettled: settled,
    })

    let releaseFirst!: () => void
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve
    })

    const added1 = enqueue({
      key: 'op1:s1',
      targetKey: 's1',
      label: '采集',
      targetLabel: '源1',
      run: async () => {
        order.push('start:s1:1')
        await firstGate
        order.push('end:s1:1')
        return 'ok1'
      },
    })
    const addedDup = enqueue({
      key: 'op1:s1',
      targetKey: 's1',
      label: '采集',
      targetLabel: '源1',
      run: async () => 'dup',
    })
    const added2 = enqueue({
      key: 'op2:s1',
      targetKey: 's1',
      label: '解析',
      targetLabel: '源1',
      run: async () => {
        order.push('start:s1:2')
        return 'ok2'
      },
    })
    const addedOther = enqueue({
      key: 'op1:s2',
      targetKey: 's2',
      label: '采集',
      targetLabel: '源2',
      run: async () => {
        order.push('start:s2')
        return 'ok3'
      },
    })

    expect(added1).toBe(true)
    expect(addedDup).toBe(false)
    expect(added2).toBe(true)
    expect(addedOther).toBe(true)

    await new Promise((resolve) => setTimeout(resolve, 10))
    // s2 立即并发启动，但 s1 的第二个任务必须等 s1 第一个结束
    expect(order).toContain('start:s1:1')
    expect(order).toContain('start:s2')
    expect(order).not.toContain('start:s1:2')

    releaseFirst()
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(order.indexOf('end:s1:1')).toBeLessThan(order.indexOf('start:s1:2'))
    expect(settled).toHaveBeenCalledTimes(3)
  })

  it('dispose 后取消等待任务且不再触发 onSuccess/onSettled 或继续调度', async () => {
    const onSuccess = vi.fn()
    const onSettled = vi.fn()
    const secondRun = vi.fn(async () => 'should-not-run')
    const { enqueue, dispose, queuedCount } = useOperationQueue({
      maxConcurrency: 1,
      onSuccess,
      onSettled,
    })

    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })

    enqueue({
      key: 'k1',
      targetKey: 't1',
      label: '采集',
      targetLabel: '源1',
      run: async () => {
        await gate
        return 'ok'
      },
    })
    enqueue({
      key: 'k2',
      targetKey: 't2',
      label: '采集',
      targetLabel: '源2',
      run: secondRun,
    })
    expect(queuedCount.value).toBe(1)

    dispose()
    expect(queuedCount.value).toBe(0)
    release()
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(onSuccess).not.toHaveBeenCalled()
    expect(onSettled).not.toHaveBeenCalled()
    expect(secondRun).not.toHaveBeenCalled()
  })
})
