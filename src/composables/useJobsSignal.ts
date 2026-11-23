import { ref } from 'vue'

/**
 * 轻量级跨组件通知信号：当任意运维页提交了后台异步任务时递增，
 * `JobsDrawer` 监听后立即刷新一次并激活顶部徽标轮询。
 */
export const jobsSignal = ref(0)

export function notifyJobsChanged(): void {
  jobsSignal.value += 1
}
