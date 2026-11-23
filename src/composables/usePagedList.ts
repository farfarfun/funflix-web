import { getCurrentScope, onScopeDispose, ref, shallowRef } from 'vue'

import type { Page } from '@/api/types'

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException
    ? err.name === 'AbortError'
    : err instanceof Error && err.name === 'AbortError'
}

/**
 * 翻页列表的取数、加载态、错误态与在途请求取消。
 *
 * 兼具请求序号 + `AbortController`：连续输入搜索词或快速翻页时主动取消上一个
 * 仍在途的 HTTP 请求，既避免旧结果覆盖新结果，也节省后端与浏览器连接开销。
 */
export function usePagedList<T>(
  load: (page: number, size: number, signal: AbortSignal) => Promise<Page<T>>,
  initialSize = 20,
) {
  const items = shallowRef<T[]>([])
  const total = ref(0)
  const page = ref(1)
  const size = ref(initialSize)
  const loading = ref(false)
  const error = ref<string | null>(null)

  let latest = 0
  let controller: AbortController | null = null

  function abortInFlight(): void {
    controller?.abort()
    controller = null
  }

  if (getCurrentScope()) {
    onScopeDispose(abortInFlight)
  }

  async function refresh(): Promise<void> {
    abortInFlight()
    const current = new AbortController()
    controller = current
    const token = ++latest
    loading.value = true
    error.value = null
    try {
      const data = await load(page.value, size.value, current.signal)
      if (token !== latest || current.signal.aborted) return
      items.value = data.items
      total.value = data.total
    } catch (e) {
      if (token !== latest || current.signal.aborted || isAbortError(e)) return
      error.value = e instanceof Error ? e.message : String(e)
      items.value = []
      total.value = 0
    } finally {
      if (token === latest) {
        if (controller === current) controller = null
        loading.value = false
      }
    }
  }

  /** 换页：保留筛选条件。 */
  function goto(next: number): void {
    page.value = next
    void refresh()
  }

  /** 改筛选条件后调用：回到第一页，否则会停在一个可能不存在的页码上。 */
  function reload(): void {
    page.value = 1
    void refresh()
  }

  function setSize(next: number): void {
    size.value = next
    reload()
  }

  return { items, total, page, size, loading, error, refresh, goto, reload, setSize }
}
