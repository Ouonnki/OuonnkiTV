import { LOGIN_RATE_LIMIT_MAX_FAILURES, LOGIN_RATE_LIMIT_WINDOW_MS } from './constants'
import type { UpstashRestClient } from '../storage/upstash-adapter'

/**
 * 限流器端口：内存实现返回同步值，Redis 实现返回 Promise，
 * services 层一律 await，两种部署形态共用同一调用面。
 */
export interface RateLimiterPort {
  isBlocked(ip: string): boolean | Promise<boolean>
  recordFailure(ip: string): void | Promise<void>
  reset(ip: string): void | Promise<void>
}

/** Redis key 里的 IP 段做长度上限，防伪造超长 X-Forwarded-For 撑爆 key */
const MAX_IP_KEY_LENGTH = 64

interface FailureWindow {
  failures: number[]
}

/**
 * per-IP 内存滑窗登录限流：窗口内连续失败达到上限后拒绝，
 * 直到窗口滑出。进程内状态，重启即清零（单管理员场景可接受）。
 */
export class LoginRateLimiter implements RateLimiterPort {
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

/**
 * 跨实例 Redis 固定窗口限流（serverless 部署用）：
 * 窗口内失败计数存 Redis，任意函数实例共享。每次失败刷新窗口 TTL
 * （pipeline 原子），连续爆破持续被封，停止失败窗口滑出后自动解封。
 */
export class RedisLoginRateLimiter implements RateLimiterPort {
  readonly #client: UpstashRestClient
  readonly #windowSeconds: number
  readonly #maxFailures: number

  constructor(client: UpstashRestClient, windowMs = LOGIN_RATE_LIMIT_WINDOW_MS, maxFailures = LOGIN_RATE_LIMIT_MAX_FAILURES) {
    this.#client = client
    this.#windowSeconds = Math.max(1, Math.floor(windowMs / 1000))
    this.#maxFailures = maxFailures
  }

  async isBlocked(ip: string): Promise<boolean> {
    const count = await this.#client.get(this.key(ip))
    return typeof count === 'string' && Number(count) >= this.#maxFailures
  }

  async recordFailure(ip: string): Promise<void> {
    // INCR + EXPIRE 走同一条 pipeline，避免 INCR 后进程被杀留下无 TTL 的永久 key
    await this.#client.pipeline([
      ['INCR', this.key(ip)],
      ['EXPIRE', this.key(ip), this.#windowSeconds],
    ])
  }

  async reset(ip: string): Promise<void> {
    await this.#client.del(this.key(ip))
  }

  private key(ip: string): string {
    const safe = ip.length > MAX_IP_KEY_LENGTH ? ip.slice(0, MAX_IP_KEY_LENGTH) : ip
    return `${this.#client.keyPrefix}:ratelimit:${safe}`
  }
}
