import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { hashPassword } from '../auth/password'
import { LoginRateLimiter } from '../auth/rate-limiter'
import { createEmptyUserState, type UserState } from '../domain/user-state'
import { FileStorageAdapter } from '../storage/file-adapter'
import { SESSION_COOKIE_NAME, createApiHandler, type ApiRequest, type PersistenceConfig } from './api'

let dirs: string[] = []

afterEach(async () => {
  await Promise.all(dirs.map(dir => fs.rm(dir, { recursive: true, force: true })))
  dirs = []
})

const PASSWORD = 'admin-password-123'
const SECRET = 'session-secret'

async function makeConfig(opts?: { hash?: string | null; secret?: string | null }): Promise<PersistenceConfig> {
  const base = await fs.mkdtemp(path.join(tmpdir(), 'api-test-'))
  dirs.push(base)
  return {
    storage: new FileStorageAdapter(base),
    adminPasswordHash: opts?.hash !== undefined ? opts.hash : await hashPassword(PASSWORD),
    sessionSecret: opts?.secret !== undefined ? opts.secret : SECRET,
    rateLimiter: new LoginRateLimiter(60_000, 1000),
  }
}

function req(overrides: Partial<ApiRequest> & { path: string }): ApiRequest {
  return { method: 'GET', cookieHeader: '', ip: '127.0.0.1', secure: false, ...overrides }
}

async function login(handler: ReturnType<typeof createApiHandler>['handle'], secure = false): Promise<string> {
  const response = await handler(
    req({ method: 'POST', path: '/auth/login', body: { password: PASSWORD }, secure }),
  )
  expect(response.status).toBe(200)
  return response.cookie?.value ?? ''
}

function state(): UserState {
  return createEmptyUserState(0)
}

describe('createApiHandler', () => {
  it('storage-status reports local mode when unconfigured', async () => {
    const config = await makeConfig({ hash: null, secret: null })
    const handler = createApiHandler(config).handle
    const response = await handler(req({ path: '/storage-status' }))
    expect(response.status).toBe(200)
    expect(response.body).toMatchObject({ mode: 'local', configured: false, driver: 'file' })
  })

  it('storage-status reports server mode and availability when configured', async () => {
    const handler = createApiHandler(await makeConfig()).handle
    const response = await handler(req({ path: '/storage-status' }))
    expect(response.body).toMatchObject({ mode: 'server', configured: true, available: true, driver: 'file' })
  })

  it('login rejects wrong password with INVALID_CREDENTIALS and no cookie', async () => {
    const handler = createApiHandler(await makeConfig()).handle
    const response = await handler(req({ method: 'POST', path: '/auth/login', body: { password: 'wrong' } }))
    expect(response.status).toBe(401)
    expect(response.body).toMatchObject({ code: 'INVALID_CREDENTIALS', retryable: false })
    expect(response.cookie).toBeUndefined()
  })

  it('login sets HttpOnly SameSite=Lax cookie and marks Secure over https', async () => {
    const config = await makeConfig()
    const handler = createApiHandler(config).handle
    const http = await handler(req({ method: 'POST', path: '/auth/login', body: { password: PASSWORD } }))
    expect(http.cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', secure: false, path: '/' })
    const https = await handler(req({ method: 'POST', path: '/auth/login', body: { password: PASSWORD }, secure: true }))
    expect(https.cookie?.secure).toBe(true)
  })

  it('login is rate limited after repeated failures', async () => {
    const config = await makeConfig()
    config.rateLimiter = new LoginRateLimiter(60_000, 2)
    const handler = createApiHandler(config).handle
    for (let i = 0; i < 2; i++) {
      const bad = await handler(req({ method: 'POST', path: '/auth/login', body: { password: 'x' } }))
      expect(bad.status).toBe(401)
    }
    const blocked = await handler(req({ method: 'POST', path: '/auth/login', body: { password: PASSWORD } }))
    expect(blocked.status).toBe(429)
    expect(blocked.body).toMatchObject({ code: 'RATE_LIMITED', retryable: true })
  })

  it('login fails with STORAGE_NOT_CONFIGURED when env missing', async () => {
    const handler = createApiHandler(await makeConfig({ hash: null })).handle
    const response = await handler(req({ method: 'POST', path: '/auth/login', body: { password: 'x' } }))
    expect(response.status).toBe(409)
    expect(response.body).toMatchObject({ code: 'STORAGE_NOT_CONFIGURED' })
  })

  it('session endpoint reports authenticated only with valid cookie', async () => {
    const handler = createApiHandler(await makeConfig()).handle
    const anon = await handler(req({ path: '/auth/session' }))
    expect(anon.body).toEqual({ authenticated: false })

    const token = await login(handler)
    const authed = await handler(req({ path: '/auth/session', cookieHeader: `${SESSION_COOKIE_NAME}=${token}` }))
    expect(authed.body).toEqual({ authenticated: true, user: { id: 'admin', role: 'admin' } })
  })

  it('logout clears the session cookie', async () => {
    const handler = createApiHandler(await makeConfig()).handle
    const response = await handler(req({ method: 'POST', path: '/auth/logout' }))
    expect(response.status).toBe(200)
    expect(response.cookie).toMatchObject({ clear: true, value: '' })
  })

  it('sync GET requires auth', async () => {
    const handler = createApiHandler(await makeConfig()).handle
    const response = await handler(req({ path: '/sync' }))
    expect(response.status).toBe(401)
    expect(response.body).toMatchObject({ code: 'AUTH_REQUIRED' })
  })

  it('sync GET returns empty marker when server has no data', async () => {
    const handler = createApiHandler(await makeConfig()).handle
    const token = await login(handler)
    const response = await handler(req({ path: '/sync', cookieHeader: `${SESSION_COOKIE_NAME}=${token}` }))
    expect(response.status).toBe(200)
    expect(response.body).toMatchObject({ empty: true, revision: 0 })
  })

  it('sync PUT stores state with If-Match and returns new revision', async () => {
    const handler = createApiHandler(await makeConfig()).handle
    const token = await login(handler)
    const cookie = `${SESSION_COOKIE_NAME}=${token}`
    const put = await handler(
      req({ method: 'PUT', path: '/sync', ifMatch: '0', body: state(), cookieHeader: cookie }),
    )
    expect(put.status).toBe(200)
    expect(put.body).toMatchObject({ revision: 1 })

    const get = await handler(req({ path: '/sync', cookieHeader: cookie }))
    expect(get.body).toMatchObject({ empty: false, revision: 1 })
  })

  it('sync PUT returns REVISION_CONFLICT with serverRevision on stale If-Match', async () => {
    const handler = createApiHandler(await makeConfig()).handle
    const token = await login(handler)
    const cookie = `${SESSION_COOKIE_NAME}=${token}`
    await handler(req({ method: 'PUT', path: '/sync', ifMatch: '0', body: state(), cookieHeader: cookie }))
    const stale = await handler(req({ method: 'PUT', path: '/sync', ifMatch: '0', body: state(), cookieHeader: cookie }))
    expect(stale.status).toBe(409)
    expect(stale.body).toMatchObject({ code: 'REVISION_CONFLICT', retryable: true, serverRevision: 1 })
  })

  it('sync PUT rejects invalid schema with INVALID_STATE_SCHEMA', async () => {
    const handler = createApiHandler(await makeConfig()).handle
    const token = await login(handler)
    const response = await handler(
      req({
        method: 'PUT',
        path: '/sync',
        ifMatch: '0',
        body: { schemaVersion: 1, revision: 'x' },
        cookieHeader: `${SESSION_COOKIE_NAME}=${token}`,
      }),
    )
    expect(response.status).toBe(400)
    expect(response.body).toMatchObject({ code: 'INVALID_STATE_SCHEMA' })
  })

  it('sync PUT rejects future schemaVersion with UNSUPPORTED_SCHEMA_VERSION', async () => {
    const handler = createApiHandler(await makeConfig()).handle
    const token = await login(handler)
    const response = await handler(
      req({
        method: 'PUT',
        path: '/sync',
        ifMatch: '0',
        body: { ...state(), schemaVersion: 99 },
        cookieHeader: `${SESSION_COOKIE_NAME}=${token}`,
      }),
    )
    expect(response.status).toBe(428)
    expect(response.body).toMatchObject({ code: 'UNSUPPORTED_SCHEMA_VERSION' })
  })

  it('sync PUT without valid If-Match fails', async () => {
    const handler = createApiHandler(await makeConfig()).handle
    const token = await login(handler)
    const response = await handler(
      req({ method: 'PUT', path: '/sync', body: state(), cookieHeader: `${SESSION_COOKIE_NAME}=${token}` }),
    )
    expect(response.status).toBe(400)
  })

  it('sync DELETE removes server state', async () => {
    const handler = createApiHandler(await makeConfig()).handle
    const token = await login(handler)
    const cookie = `${SESSION_COOKIE_NAME}=${token}`
    await handler(req({ method: 'PUT', path: '/sync', ifMatch: '0', body: state(), cookieHeader: cookie }))
    const removed = await handler(req({ method: 'DELETE', path: '/sync', cookieHeader: cookie }))
    expect(removed.body).toEqual({ success: true })
    const get = await handler(req({ path: '/sync', cookieHeader: cookie }))
    expect(get.body).toMatchObject({ empty: true })
  })

  it('unknown api path returns 404', async () => {
    const handler = createApiHandler(await makeConfig()).handle
    const response = await handler(req({ path: '/nope' }))
    expect(response.status).toBe(404)
  })

  it('password change invalidates existing sessions', async () => {
    const config = await makeConfig()
    const handler = createApiHandler(config).handle
    const token = await login(handler)
    // 模拟更换 ADMIN_PASSWORD_HASH
    config.adminPasswordHash = await hashPassword('new-password-456')
    const response = await handler(
      req({ path: '/auth/session', cookieHeader: `${SESSION_COOKIE_NAME}=${token}` }),
    )
    expect(response.body).toEqual({ authenticated: false })
  })
})
