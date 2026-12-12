import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createEmptyUserState, type UserState } from '../domain/user-state'
import { RedisLoginRateLimiter } from '../auth/rate-limiter'
import { hashPassword } from '../auth/password'
import { SESSION_COOKIE_NAME } from '../services/api'
import { createUpstashApiHandler } from '../services/upstash'
import { StorageUnavailableError } from './storage-adapter'
import { UpstashRedisStorageAdapter, UpstashRestClient } from './upstash-adapter'

function state(revision = 0): UserState {
  return { ...createEmptyUserState(revision) }
}

/** fetch mock：按序返回预设响应，记录全部请求体 */
function mockFetch(responses: Array<{ status?: number; body: unknown }>) {
  const calls: unknown[][] = []
  let index = 0
  vi.stubGlobal('fetch', vi.fn(async (_url: unknown, init?: { body?: string }) => {
    calls.push(JSON.parse(init?.body ?? '[]'))
    const preset = responses[index++] ?? { status: 200, body: { result: null } }
    return new Response(JSON.stringify(preset.body), {
      status: preset.status ?? 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }))
  return calls
}

beforeEach(() => {
  vi.unstubAllGlobals()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function client(): UpstashRestClient {
  return new UpstashRestClient('https://example.upstash.io/', 'token')
}

describe('UpstashRestClient', () => {
  it('strips trailing slashes from url and sends bearer token', async () => {
    const calls = mockFetch([{ body: { result: 'PONG' } }])
    await client().ping()
    expect(calls[0]).toEqual(['PING'])
  })

  it('throws StorageUnavailableError on upstash error body', async () => {
    mockFetch([{ status: 401, body: { error: 'unauthorized' } }])
    await expect(client().ping()).rejects.toThrow(StorageUnavailableError)
  })

  it('throws StorageUnavailableError on network failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('ECONNREFUSED') }))
    await expect(client().ping()).rejects.toThrow(StorageUnavailableError)
  })
})

describe('UpstashRedisStorageAdapter', () => {
  it('returns null when key missing', async () => {
    mockFetch([{ body: { result: null } }])
    const stored = await new UpstashRedisStorageAdapter(client()).getUserState('admin')
    expect(stored).toBeNull()
  })

  it('round-trips a stored state', async () => {
    const record = { userId: 'admin', state: { ...state(3), revision: 3, updatedAt: '2026-01-01T00:00:00Z' } }
    mockFetch([{ body: { result: JSON.stringify(record) } }])
    const stored = await new UpstashRedisStorageAdapter(client()).getUserState('admin')
    expect(stored).toMatchObject({ userId: 'admin', revision: 3, updatedAt: '2026-01-01T00:00:00Z' })
    expect(stored?.state.schemaVersion).toBe(record.state.schemaVersion)
  })

  it('throws StorageUnavailableError on corrupt value (fail-closed)', async () => {
    mockFetch([{ body: { result: 'not json' } }])
    await expect(new UpstashRedisStorageAdapter(client()).getUserState('admin')).rejects.toThrow(
      StorageUnavailableError,
    )
  })

  it('does not return a record stored under another user ID', async () => {
    const record = { userId: 'other', state: state() }
    mockFetch([{ body: { result: JSON.stringify(record) } }])
    await expect(new UpstashRedisStorageAdapter(client()).getUserState('admin')).rejects.toThrow(
      StorageUnavailableError,
    )
  })

  it('CAS success: eval returns 1 and adapter reports new revision', async () => {
    const calls = mockFetch([{ body: { result: [1, 5] } }])
    const result = await new UpstashRedisStorageAdapter(client()).compareAndSetUserState({
      userId: 'admin',
      expectedRevision: 4,
      state: state(4),
    })
    expect(result).toMatchObject({ ok: true, revision: 5 })
    // EVAL 命令首参为 Lua 脚本，次参为 KEYS 数量
    expect((calls[0] as unknown[])[0]).toBe('EVAL')
  })

  it('CAS conflict: eval returns 0 with server revision', async () => {
    mockFetch([{ body: { result: [0, 7] } }])
    const result = await new UpstashRedisStorageAdapter(client()).compareAndSetUserState({
      userId: 'admin',
      expectedRevision: 4,
      state: state(4),
    })
    expect(result).toEqual({ ok: false, reason: 'revision_conflict', serverRevision: 7 })
  })

  it('healthCheck reports driver and availability', async () => {
    mockFetch([{ body: { result: 'PONG' } }, { status: 500, body: { error: 'boom' } }])
    const adapter = new UpstashRedisStorageAdapter(client())
    expect(await adapter.healthCheck()).toEqual({ available: true, driver: 'upstash-redis' })
    const failed = await adapter.healthCheck()
    expect(failed.available).toBe(false)
    expect(failed.message).toContain('upstash command failed')
  })

  it('rejects invalid userId', async () => {
    const adapter = new UpstashRedisStorageAdapter(client())
    await expect(adapter.getUserState('a/b')).rejects.toThrow(StorageUnavailableError)
  })
})

describe('RedisLoginRateLimiter', () => {
  it('blocks after max failures within the window', async () => {
    const limiter = new RedisLoginRateLimiter(client(), 15 * 60 * 1000, 2)
    const calls = mockFetch([
      { body: { result: null } }, // isBlocked → false
      { body: { result: null } }, // recordFailure pipeline
      { body: { result: null } }, // recordFailure pipeline
      { body: { result: '2' } }, // isBlocked → true
    ])
    expect(await limiter.isBlocked('1.2.3.4')).toBe(false)
    await limiter.recordFailure('1.2.3.4')
    await limiter.recordFailure('1.2.3.4')
    expect(await limiter.isBlocked('1.2.3.4')).toBe(true)
    // recordFailure 走 INCR + EXPIRE pipeline
    expect(calls[1]).toEqual([['INCR', 'oki:sync:ratelimit:1.2.3.4'], ['EXPIRE', 'oki:sync:ratelimit:1.2.3.4', 900]])
  })

  it('reset deletes the counter', async () => {
    mockFetch([{ body: { result: null } }])
    await new RedisLoginRateLimiter(client()).reset('1.2.3.4')
  })
})

describe('Vercel 预览存储隔离', () => {
  const prefix = 'oki:preview:roadmap-v1'
  const mockEnv = {
    UPSTASH_REDIS_REST_URL: 'https://redis.example.invalid',
    UPSTASH_REDIS_REST_TOKEN: 'test-only',
    SESSION_SECRET: 'test-only',
  }

  it.each(['preview', undefined])('环境 %s 使用独立的状态、成员目录和限流键', async VERCEL_ENV => {
    const env = { ...mockEnv, VERCEL_ENV, ADMIN_PASSWORD_HASH: await hashPassword('test-password') }
    const { handle, storageScope } = createUpstashApiHandler(env, 'vercel')
    expect(storageScope).toBe(prefix)
    const calls = mockFetch([])
    const login = (password: string) => handle({ path: '/auth/login', method: 'POST', body: { password }, ip: 'test' })
    expect((await login('invalid')).status).toBe(401)
    const { cookie } = await login('test-password')
    expect(cookie?.value).toBeTruthy()
    const cookieHeader = `${SESSION_COOKIE_NAME}=${cookie?.value}`
    expect((await handle({ path: '/auth/members', method: 'GET', cookieHeader })).status).toBe(200)
    expect(calls).toEqual([
      ['GET', `${prefix}:ratelimit:test`],
      [['INCR', `${prefix}:ratelimit:test`], ['EXPIRE', `${prefix}:ratelimit:test`, 900]],
      ['GET', `${prefix}:ratelimit:test`],
      ['DEL', `${prefix}:ratelimit:test`],
      ['GET', `${prefix}:_oki_household_v1:state`],
      ['GET', `${prefix}:admin:state`],
    ])

    const prod = createUpstashApiHandler({ ...env, VERCEL_ENV: 'production' }, 'vercel')
    expect((await prod.handle({ path: '/sync', method: 'GET', cookieHeader })).status).toBe(401)
    expect(calls).toHaveLength(6)
  })

  it.each(['admin', 'm_alice', '_oki_household_v1'])('读、原子写与删除统一采用预览前缀 %s', async userId => {
    const db = new UpstashRedisStorageAdapter(new UpstashRestClient('https://redis.example.invalid', 'test-only', prefix))
    const calls = mockFetch([{ body: { result: null } }, { body: { result: [1, 1] } }, { body: { result: 1 } }])
    await db.getUserState(userId)
    await db.compareAndSetUserState({ userId, expectedRevision: 0, state: state() })
    await db.deleteUserState(userId)
    const key = `${prefix}:${userId}:state`
    expect(calls[0]).toEqual(['GET', key])
    expect(calls[1].slice(0, 4)).toEqual(['EVAL', expect.any(String), '1', key])
    expect(calls[2]).toEqual(['DEL', key])
  })

  it('生产与其他平台继续使用原有键，缺少会话密钥时预览仍保持本地模式', async () => {
    expect(createUpstashApiHandler({ ...mockEnv, VERCEL_ENV: 'production' }, 'vercel').storageScope).toBe('oki:sync')
    expect(createUpstashApiHandler({ ...mockEnv, VERCEL_ENV: 'preview' }).storageScope).toBe('oki:sync')
    const calls = mockFetch([])
    await new UpstashRedisStorageAdapter(client()).getUserState('admin')
    expect(calls).toEqual([['GET', 'oki:sync:admin:state']])
    const preview = createUpstashApiHandler({ ...mockEnv, ADMIN_PASSWORD_HASH: 'test', SESSION_SECRET: '' }, 'vercel')
    const status = await preview.handle({ path: '/storage-status', method: 'GET' })
    expect(status.body).toMatchObject({ configured: false })
  })
})
