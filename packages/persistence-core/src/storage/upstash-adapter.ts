/**
 * Upstash Redis REST 存储 Adapter（Vercel 等 serverless 部署用）。
 *
 * - 裸 REST（fetch），不引入 SDK：serverless 函数零额外依赖。
 * - CAS 原子性：revision 比较与新值写入在同一条 EVAL（Lua）内完成，
 *   多实例并发下不会丢更新。
 * - 损坏防护：读到无法解析/校验的值时 fail-closed（STORAGE_UNAVAILABLE），
 *   不自动覆盖、不静默清空；`deleteUserState` 是人工恢复通道。
 */

import { validateUserState, type UserState } from '../domain/user-state'
import {
  StorageUnavailableError,
  type CompareAndSetResult,
  type StorageAdapter,
  type StoredUserState,
} from './storage-adapter'

const USER_ID_PATTERN = /^[a-zA-Z0-9_-]+$/

interface StoredRecord {
  userId: string
  state: UserState
}

/** 单条 Redis 命令结果：成功为 result，失败为 error */
interface UpstashResponse {
  result?: unknown
  error?: string
}

/** Upstash REST 客户端：POST 单命令数组，响应 {result} 或 {error} */
export class UpstashRestClient {
  readonly #url: string
  readonly #token: string

  constructor(url: string, token: string, readonly keyPrefix = 'oki:sync') {
    this.#url = url.replace(/\/+$/, '')
    this.#token = token
  }

  /** 执行单条命令并返回 result；网络故障 / Upstash 错误一律抛 StorageUnavailableError */
  async command<T = unknown>(args: unknown[]): Promise<T> {
    let response: Response
    try {
      response = await fetch(this.#url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.#token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(args),
      })
    } catch (error) {
      throw new StorageUnavailableError(`upstash request failed: ${(error as Error).message}`)
    }
    let body: UpstashResponse
    try {
      body = (await response.json()) as UpstashResponse
    } catch {
      throw new StorageUnavailableError(`upstash responded ${response.status} without JSON body`)
    }
    if (!response.ok || body.error !== undefined) {
      throw new StorageUnavailableError(`upstash command failed: ${body.error ?? response.status}`)
    }
    return body.result as T
  }

  get(key: string): Promise<string | null> {
    return this.command<string | null>(['GET', key])
  }

  set(key: string, value: string): Promise<unknown> {
    return this.command(['SET', key, value])
  }

  del(key: string): Promise<unknown> {
    return this.command(['DEL', key])
  }

  ping(): Promise<unknown> {
    return this.command(['PING'])
  }

  incr(key: string): Promise<number> {
    return this.command<number>(['INCR', key])
  }

  expire(key: string, seconds: number): Promise<unknown> {
    return this.command(['EXPIRE', key, seconds])
  }

  /** 执行 pipeline（二维命令数组）；Upstash REST 要求打 /pipeline 端点，普通端点会报 unsupported arg type */
  async pipeline(commands: unknown[][]): Promise<unknown[]> {
    let response: Response
    try {
      response = await fetch(`${this.#url}/pipeline`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.#token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(commands),
      })
    } catch (error) {
      throw new StorageUnavailableError(`upstash request failed: ${(error as Error).message}`)
    }
    let body: UpstashResponse[] | UpstashResponse
    try {
      body = (await response.json()) as UpstashResponse[] | UpstashResponse
    } catch {
      throw new StorageUnavailableError(`upstash responded ${response.status} without JSON body`)
    }
    const results = Array.isArray(body) ? body : [body]
    const firstError = results.find(entry => !response.ok || entry.error !== undefined)
    if (firstError) {
      throw new StorageUnavailableError(`upstash command failed: ${firstError.error ?? response.status}`)
    }
    return results.map(entry => entry.result)
  }

  /** Lua 原子 CAS：比较 revision 一致（或键不存在且 expected=0）才写入新值 */
  evalCas(key: string, expectedRevision: number, newRecordJson: string, newRevision: number): Promise<[number, number]> {
    return this.command<[number, number]>(['EVAL', CAS_SCRIPT, '1', key, String(expectedRevision), newRecordJson, String(newRevision)])
  }
}

/*
 * KEYS[1] = state key
 * ARGV[1] = expectedRevision, ARGV[2] = 新值 JSON, ARGV[3] = newRevision
 * 返回 {1, newRevision} 表示成功；{0, serverRevision} 表示 revision 不匹配。
 * 键存在但值损坏（cjson 解析失败）时整个 EVAL 报错 → 上层归为 STORAGE_UNAVAILABLE。
 */
const CAS_SCRIPT = `
local current = redis.call('GET', KEYS[1])
if current then
  local currentRevision = tonumber(cjson.decode(current).state.revision)
  if currentRevision ~= tonumber(ARGV[1]) then
    return {0, currentRevision}
  end
elseif tonumber(ARGV[1]) ~= 0 then
  return {0, 0}
end
redis.call('SET', KEYS[1], ARGV[2])
return {1, tonumber(ARGV[3])}
`

export class UpstashRedisStorageAdapter implements StorageAdapter {
  readonly driver = 'upstash-redis'
  readonly #client: UpstashRestClient

  constructor(client: UpstashRestClient) {
    this.#client = client
  }

  async getUserState(userId: string): Promise<StoredUserState | null> {
    this.assertUserId(userId)
    const raw = await this.#client.get(this.stateKey(userId))
    if (raw === null) return null
    const parsed = this.parseStored(userId, raw)
    if ('error' in parsed) {
      throw new StorageUnavailableError(`state for user "${userId}" is corrupt: ${parsed.error}`)
    }
    return {
      userId,
      revision: parsed.state.revision,
      updatedAt: parsed.state.updatedAt,
      state: parsed.state,
    }
  }

  async compareAndSetUserState(input: {
    userId: string
    expectedRevision: number
    state: UserState
  }): Promise<CompareAndSetResult> {
    const { userId, expectedRevision, state } = input
    this.assertUserId(userId)

    const newRevision = expectedRevision + 1
    const updatedAt = new Date().toISOString()
    const record: StoredRecord = {
      userId,
      state: { ...state, revision: newRevision, updatedAt },
    }
    try {
      const [ok, revision] = await this.#client.evalCas(
        this.stateKey(userId),
        expectedRevision,
        JSON.stringify(record),
        newRevision,
      )
      if (ok === 1) {
        return { ok: true, revision: newRevision, updatedAt }
      }
      return { ok: false, reason: 'revision_conflict', serverRevision: revision }
    } catch (error) {
      if (error instanceof StorageUnavailableError) throw error
      throw new StorageUnavailableError(`CAS failed: ${(error as Error).message}`)
    }
  }

  async deleteUserState(userId: string): Promise<void> {
    this.assertUserId(userId)
    await this.#client.del(this.stateKey(userId))
  }

  async healthCheck(): Promise<{ available: boolean; driver: string; message?: string }> {
    try {
      await this.#client.ping()
      return { available: true, driver: this.driver }
    } catch (error) {
      return {
        available: false,
        driver: this.driver,
        message: error instanceof Error ? error.message : String(error),
      }
    }
  }

  /** 键前缀与 FileStorageAdapter 的 <dir>/<userId>/state.json 对应 */
  private stateKey(userId: string): string {
    return `${this.#client.keyPrefix}:${userId}:state`
  }

  private assertUserId(userId: string): void {
    if (!USER_ID_PATTERN.test(userId)) {
      throw new StorageUnavailableError(`invalid userId: ${userId}`)
    }
  }

  /** 返回含 state 表示合法；含 error 表示损坏原因 */
  private parseStored(userId: string, raw: string): { state: UserState } | { error: string } {
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      return { error: 'unparseable JSON' }
    }
    const envelope = parsed as StoredRecord | null
    if (!envelope || envelope.userId !== userId || !envelope.state) {
      return { error: 'invalid envelope' }
    }
    const result = validateUserState(envelope.state)
    if (!result.ok) {
      return { error: result.message ?? 'invalid state schema' }
    }
    return { state: envelope.state }
  }
}
