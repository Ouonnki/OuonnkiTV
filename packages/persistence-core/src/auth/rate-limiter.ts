import { LOGIN_RATE_LIMIT_MAX_FAILURES, LOGIN_RATE_LIMIT_WINDOW_MS } from './constants'

interface FailureWindow {
  failures: number[]
}

/**
 * per-IP 内存滑窗登录限流：窗口内连续失败达到上限后拒绝，
 * 直到窗口滑出。进程内状态，重启即清零（单管理员场景可接受）。
 */
export class LoginRateLimiter {
  readonly #windows = new Map<string, FailureWindow>()
  readonly #windowMs: number
  readonly #maxFailures: number

  constructor(windowMs = LOGIN_RATE_LIMIT_WINDOW_MS, maxFailures = LOGIN_RATE_LIMIT_MAX_FAILURES) {
    this.#windowMs = windowMs
    this.#maxFailures = maxFailures
  }

  /** 当前来源是否被限流拒绝 */
  isBlocked(ip: string, now = Date.now()): boolean {
    const window = this.#windows.get(ip)
    if (!window) return false
    this.#prune(window, now)
    return window.failures.length >= this.#maxFailures
  }

  /** 记录一次失败 */
  recordFailure(ip: string, now = Date.now()): void {
    const window = this.#windows.get(ip) ?? { failures: [] }
    this.#prune(window, now)
    window.failures.push(now)
    this.#windows.set(ip, window)
  }

  /** 登录成功后清除该来源的失败记录 */
  reset(ip: string): void {
    this.#windows.delete(ip)
  }

  #prune(window: FailureWindow, now: number): void {
    if (window.failures.length === 0) return
    const cutoff = now - this.#windowMs
    while (window.failures.length > 0 && window.failures[0] <= cutoff) {
      window.failures.shift()
    }
    if (window.failures.length === 0) {
      // 空窗口不主动删除 key：reset/clear 场景由调用方负责
    }
  }
}
