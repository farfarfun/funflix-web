/** 安全封装 localStorage，避免隐私模式或受限存储环境下抛异常阻断页面初始化。 */

export function storageGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

export function storageSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // 配额耗尽或受限隐私模式下静默降级为内存态
  }
}

export function storageRemove(key: string): void {
  try {
    window.localStorage.removeItem(key)
  } catch {
    // 忽略存储异常
  }
}
