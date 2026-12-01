/**
 * 通用并发操作队列（供 SourcesView / ProvidersView 等运维页复用）。
 *
 * 约束：
 * - 不同 target 最多 `maxConcurrency` 路并发（默认 4）
 * - 同一 `targetKey` 串行执行，避免对同一个采集源或网盘同时叠加多个操作
 * - 同一 `taskKey` 去重，避免重复入队
 * - 任务结束时触发 `onSettled` 回调，便于页面自动刷新列表状态
 */

import { ref } from 'vue'

export interface QueueTask {
  key: string
  targetKey: string
  label: string
  targetLabel: string
  run: () => Promise<string | undefined>
}

export interface UseOperationQueueOptions {
  maxConcurrency?: number
  onSuccess?: (task: QueueTask, detail: string | undefined) => void
  onError?: (task: QueueTask, err: unknown) => void
  onSettled?: (task: QueueTask, ok: boolean) => void
}

export function useOperationQueue(options: UseOperationQueueOptions = {}) {
  const maxConcurrency = options.maxConcurrency ?? 4
  const queue: QueueTask[] = []
  const pendingKeys = ref(new Set<string>())
  const activeTargets = new Set<string>()
  const queuedCount = ref(0)
  const runningCount = ref(0)
  let disposed = false

  function hasPending(key: string): boolean {
    return pendingKeys.value.has(key)
  }

  function enqueue(task: QueueTask): boolean {
    if (disposed) return false
    if (pendingKeys.value.has(task.key)) return false
    queue.push(task)
    pendingKeys.value = new Set(pendingKeys.value).add(task.key)
    queuedCount.value = queue.length
    drain()
    return true
  }

  function drain(): void {
    if (disposed) return
    while (runningCount.value < maxConcurrency) {
      const idx = queue.findIndex((t) => !activeTargets.has(t.targetKey))
      if (idx < 0) return
      const [task] = queue.splice(idx, 1)
      if (!task) return
      queuedCount.value = queue.length
      runningCount.value += 1
      activeTargets.add(task.targetKey)
      void execute(task)
    }
  }

  async function execute(task: QueueTask): Promise<void> {
    let ok = false
    try {
      const detail = await task.run()
      if (!disposed) {
        ok = true
        options.onSuccess?.(task, detail)
      }
    } catch (err) {
      if (!disposed) {
        options.onError?.(task, err)
      }
    } finally {
      const next = new Set(pendingKeys.value)
      next.delete(task.key)
      pendingKeys.value = next
      activeTargets.delete(task.targetKey)
      runningCount.value -= 1
      if (!disposed) {
        options.onSettled?.(task, ok)
        drain()
      }
    }
  }

  function cancelQueued(): number {
    const canceled = queue.splice(0)
    const next = new Set(pendingKeys.value)
    for (const task of canceled) next.delete(task.key)
    pendingKeys.value = next
    queuedCount.value = 0
    return canceled.length
  }

  function dispose(): void {
    disposed = true
    cancelQueued()
  }

  return {
    pendingKeys,
    queuedCount,
    runningCount,
    hasPending,
    enqueue,
    cancelQueued,
    dispose,
  }
}
