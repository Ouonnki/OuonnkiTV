// @vitest-environment node
import type { Context } from '@netlify/functions'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { onRequest } from '../functions/api/[[path]]'
import netlify, { config } from '../netlify/functions/persistence'
import { hashPassword } from '../packages/persistence-core/src/auth/password'
import {
  createEmptyUserState,
  MAX_STATE_BYTES,
} from '../packages/persistence-core/src/domain/user-state'

const password = 'test-password'
const ip = '192.0.2.7'
const env = {
  ADMIN_PASSWORD_HASH: '',
  SESSION_SECRET: 'test-secret',
  UPSTASH_REDIS_REST_URL: 'https://example.upstash.io',
  UPSTASH_REDIS_REST_TOKEN: 'test-token',
}

beforeAll(async () => {
  env.ADMIN_PASSWORD_HASH = await hashPassword(password)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

// 只模拟 Redis REST 边界。不同请求重新创建处理器，保留同一份外部状态。
function mockRedis() {
  const keys = new Map<string, string>()
  function command([op, key, ...args]: string[]) {
    switch (op) {
      case 'PING':
        return 'PONG'
      case 'GET':
        return keys.get(key) ?? null
      case 'DEL':
        return Number(keys.delete(key))
      case 'INCR': {
        const count = Number(keys.get(key) ?? 0) + 1
        keys.set(key, String(count))
        return count
      }
      case 'EXPIRE':
        return 1
      case 'EVAL': {
        const [, stateKey, expected, record, next] = args
        const stored = keys.get(stateKey)
        const revision = stored ? JSON.parse(stored).state.revision : 0
        if (revision !== Number(expected)) return [0, revision]
        keys.set(stateKey, record)
        return [1, Number(next)]
      }
      default:
        throw new Error('unexpected command')
    }
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      if (
        new Headers(init.headers).get('Authorization') !==
        'Bearer ' + env.UPSTASH_REDIS_REST_TOKEN
      ) {
        return Response.json({ error: 'unauthorized' }, { status: 401 })
      }
      const input = JSON.parse(String(init.body))
      if (url === env.UPSTASH_REDIS_REST_URL + '/pipeline') {
        return Response.json(input.map((args: string[]) => ({ result: command(args) })))
      }
      if (url !== env.UPSTASH_REDIS_REST_URL) throw new Error('unexpected url')
      return Response.json({ result: command(input) })
    }),
  )
  return keys
}

describe.each(['Cloudflare Pages', 'Netlify'])('%s 持久化', platform => {
  let bindings: Record<string, string | undefined>
  let keys: Map<string, string>

  beforeEach(() => {
    bindings = { ...env, KV_REST_API_URL: undefined, KV_REST_API_TOKEN: undefined }
    keys = mockRedis()
  })

  async function call(path: string, init: RequestInit = {}) {
    const request = new Request('https://example.org/api' + path, init)
    request.headers.set('Content-Type', 'application/json')
    let response: Response
    if (platform === 'Cloudflare Pages') {
      request.headers.set('CF-Connecting-IP', ip)
      response = await onRequest({ request, env: bindings })
    } else {
      expect(config.path).toContain(new URL(request.url).pathname)
      for (const [key, value] of Object.entries(bindings)) vi.stubEnv(key, value)
      response = await netlify(request, { ip } as Context)
    }
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    return response
  }

  async function login() {
    const response = await call('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    })
    expect(response.status).toBe(200)
    const cookie = response.headers.get('Set-Cookie')!
    for (const part of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/'])
      expect(cookie).toContain(part)
    return cookie.split(';')[0]
  }

  it.each(Object.keys(env))('缺少 %s 时不访问 Redis', async name => {
    bindings[name] = undefined
    const status = await call('/storage-status')
    expect(await status.json()).toMatchObject({
      mode: 'local',
      configured: false,
      available: false,
    })
    expect((await call('/auth/login', { method: 'POST' })).status).toBe(409)
    expect(await (await call('/auth/session')).json()).toEqual({ authenticated: false })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('独立实例共享家庭成员目录并校验请求的账号标识', async () => {
    const admin = await login()
    const credentials = { username: 'member', password: 'member-test-password' }
    const created = await call('/auth/members', {
      method: 'POST', headers: { cookie: admin, 'If-Match': '0' },
      body: JSON.stringify({ action: 'create', ...credentials }),
    })
    expect(created.status).toBe(200)
    const directory = await (await call('/auth/members', { headers: { cookie: admin } })).json() as { members: { id: string }[] }
    expect(directory.members).toHaveLength(1)
    expect(JSON.stringify(directory)).not.toContain('password')
    const auth = await call('/auth/login', { method: 'POST', body: JSON.stringify(credentials) })
    const headers = {
      cookie: auth.headers.get('Set-Cookie')!.split(';')[0], 'X-Oki-User': directory.members[0].id,
    }
    expect((await call('/auth/members', { headers })).status).toBe(403)
    const put = await call('/sync', {
      method: 'PUT', headers: { ...headers, 'If-Match': '0' }, body: JSON.stringify(createEmptyUserState()),
    })
    expect(put.status).toBe(200)
    expect(await (await call('/sync', { headers })).json()).toMatchObject({ revision: 1 })
    expect(await (await call('/sync', { headers: { cookie: admin } })).json()).toMatchObject({ empty: true, revision: 0 })
    expect((await call('/sync', { headers: { ...headers, 'X-Oki-User': 'admin' } })).status).toBe(401)
    await call('/auth/members', {
      method: 'POST', headers: { cookie: admin, 'If-Match': '1' },
      body: JSON.stringify({ action: 'delete', id: directory.members[0].id }),
    })
    expect((await call('/sync', { headers })).status).toBe(401)
  })

  it('不混用两组 Redis 地址和令牌', async () => {
    bindings.UPSTASH_REDIS_REST_TOKEN = undefined
    bindings.KV_REST_API_TOKEN = env.UPSTASH_REDIS_REST_TOKEN
    expect(await (await call('/storage-status')).json()).toMatchObject({ configured: false })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('兼容 KV_REST_API 配置，优先使用 Upstash 标准变量', async () => {
    bindings.KV_REST_API_URL = 'https://unused.example.org'
    bindings.KV_REST_API_TOKEN = 'unused'
    expect(await (await call('/storage-status')).json()).toMatchObject({ available: true })
    bindings.KV_REST_API_URL = bindings.UPSTASH_REDIS_REST_URL
    bindings.KV_REST_API_TOKEN = bindings.UPSTASH_REDIS_REST_TOKEN
    bindings.UPSTASH_REDIS_REST_URL = undefined
    bindings.UPSTASH_REDIS_REST_TOKEN = undefined
    expect(await (await call('/storage-status')).json()).toMatchObject({ available: true })
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('同源登录、跨请求读写、版本冲突、删除和退出', async () => {
    const status = await call('/storage-status?probe=1')
    expect(await status.json()).toEqual({
      mode: 'server',
      configured: true,
      available: true,
      driver: 'upstash-redis',
    })
    expect((await call('/sync')).status).toBe(401)
    const cookie = await login()
    const headers = { cookie }
    expect(await (await call('/auth/session', { headers })).json()).toMatchObject({
      authenticated: true,
    })
    const state = { ...createEmptyUserState(), settings: { title: '同步测试' } }
    const put = (revision: string) =>
      call('/sync', {
        method: 'PUT',
        headers: { cookie, 'If-Match': revision },
        body: JSON.stringify(state),
      })
    expect(await (await put('"0"')).json()).toMatchObject({ revision: 1 })
    const conflict = await put('0')
    expect(conflict.status).toBe(409)
    expect(await conflict.json()).toMatchObject({ code: 'REVISION_CONFLICT', serverRevision: 1 })
    expect(await (await call('/sync', { headers })).json()).toMatchObject({
      revision: 1,
      state: { settings: state.settings },
    })
    expect((await call('/sync', { method: 'DELETE', headers })).status).toBe(200)
    expect(await (await call('/sync', { headers })).json()).toMatchObject({ empty: true })
    const logout = await call('/auth/logout', { method: 'POST', headers })
    expect(logout.headers.get('Set-Cookie')).toContain('Max-Age=0')
  })

  it('按平台 IP 跨请求限流，忽略客户端转发头', async () => {
    for (let i = 0; i < 6; i++) {
      const response = await call('/auth/login', {
        method: 'POST',
        headers: { 'X-Forwarded-For': '192.0.2.' + i },
        body: JSON.stringify({ password: i < 5 ? 'wrong' : password }),
      })
      expect(response.status).toBe(i < 5 ? 401 : 429)
      expect(response.headers.has('Set-Cookie')).toBe(false)
    }
    expect(keys.get('oki:sync:ratelimit:' + ip)).toBe('5')
  })

  it('拒绝非法请求体、缺失或非法版本，不执行写入', async () => {
    const cookie = await login()
    const body = JSON.stringify(createEmptyUserState())
    const put = (value: string, headers: Record<string, string>) =>
      call('/sync', { method: 'PUT', body: value, headers: { cookie, ...headers } })
    expect((await put(body, {})).status).toBe(400)
    expect((await put(body, { 'If-Match': '"0' })).status).toBe(400)
    expect((await put('{', { 'If-Match': '0' })).status).toBe(400)
    const tooLarge = await put(' '.repeat(MAX_STATE_BYTES) + body, { 'If-Match': '0' })
    expect(tooLarge.status).toBe(413)
    expect(keys.size).toBe(0)
  })

  it('Redis 失败时状态、登录限流与同步均隐藏上游信息', async () => {
    const cookie = await login()
    vi.stubGlobal('fetch', async () =>
      Response.json({ error: env.UPSTASH_REDIS_REST_TOKEN }, { status: 401 }),
    )
    const status = await call('/storage-status')
    expect(await status.clone().json()).toMatchObject({ configured: true, available: false })
    expect(await status.text()).not.toContain(env.UPSTASH_REDIS_REST_TOKEN)
    for (const response of [
      await call('/auth/login', { method: 'POST', body: JSON.stringify({ password }) }),
      await call('/sync', { headers: { cookie } }),
    ]) {
      expect(response.status).toBe(503)
      const error = await response.json()
      expect(error).toMatchObject({ code: 'STORAGE_UNAVAILABLE', retryable: true })
      expect(JSON.stringify(error)).not.toContain(env.UPSTASH_REDIS_REST_TOKEN)
    }
  })
})
