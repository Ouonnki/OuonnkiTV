import { promises as fs } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import express from 'express'
import type { AddressInfo } from 'node:net'

import { hashPassword } from '../auth/password'
import { LoginRateLimiter } from '../auth/rate-limiter'
import { createEmptyUserState } from '../domain/user-state'
import { FileStorageAdapter } from '../storage/file-adapter'
import { createPersistenceMiddleware } from './express'

const PASSWORD = '{{SECRET_b7blwz2f}}'
let servers: http.Server[] = []
let dirs: string[] = []

afterEach(async () => {
  await Promise.all(servers.map(server => new Promise<void>((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve())
  })))
  await Promise.all(dirs.map(dir => fs.rm(dir, { recursive: true, force: true })))
  servers = []
  dirs = []
})

async function startApp(): Promise<{ baseUrl: string } & ReturnType<typeof jsonHelpers>> {
  const base = await fs.mkdtemp(path.join(tmpdir(), 'express-test-'))
  dirs.push(base)
  const app = express()
  app.use(
    '/api',
    createPersistenceMiddleware({
      storage: new FileStorageAdapter(base),
      adminPasswordHash: await hashPassword(PASSWORD),
      sessionSecret: 'integration-secret',
      rateLimiter: new LoginRateLimiter(60_000, 1000),
    }),
  )
  const server = http.createServer(app)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  servers.push(server)
  const port = (server.address() as AddressInfo).port
  return { baseUrl: `http://127.0.0.1:${port}`, ...jsonHelpers() }
}

/** fetch 包装：返回 status / set-cookie 头 / JSON body */
function jsonHelpers() {
  return {
    call: async (url: string, init?: RequestInit) => {
      const response = await fetch(url, init)
      return {
        status: response.status,
        setCookie: response.headers.get('set-cookie'),
        body: (await response.json()) as Record<string, unknown>,
      }
    },
  }
}

describe('createPersistenceMiddleware (real Express app)', () => {
  it('管理员创建账号、登录成员、切换 Cookie 与权限变更通过实际 HTTP 验证', async () => {
    const app = await startApp()
    const call = (path: string, method: string, body?: unknown, headers: Record<string, string> = {}) =>
      app.call(`${app.baseUrl}/api${path}`, { method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...headers } })
    const admin = await call('/auth/login', 'POST', { password: PASSWORD })
    const adminCookie = admin.setCookie!.split(';')[0]
    const credentials = { username: 'family', password: 'example-password' }
    const create = await call('/auth/members', 'POST', { action: 'create', ...credentials }, {
      Cookie: adminCookie, 'If-Match': '0', 'X-Oki-User': 'admin',
    })
    expect(create.status).toBe(200)
    expect(create.body).toMatchObject({ revision: 1, members: [{ username: 'family', role: 'member' }] })
    const login = await call('/auth/login', 'POST', credentials)
    const user = (login.body.user as { id: string }).id
    const headers = { Cookie: login.setCookie!.split(';')[0], 'X-Oki-User': user }
    expect((await call('/auth/session', 'GET', undefined, headers)).body).toMatchObject({ authenticated: true, user: { id: user } })
    expect((await call('/auth/members', 'POST', { action: 'delete', id: user }, headers)).status).toBe(403)
    expect((await call('/sync', 'PUT', createEmptyUserState(), { ...headers, 'If-Match': '0' })).status).toBe(200)
    const mismatched = { ...headers, 'X-Oki-User': 'admin' }
    expect((await call('/sync', 'DELETE', undefined, mismatched)).status).toBe(401)
    expect((await call('/auth/logout', 'POST', undefined, mismatched)).setCookie).toBeNull()
    expect((await call('/sync', 'GET', undefined, headers)).body).toMatchObject({ revision: 1 })
    const update = await call('/auth/members', 'POST', {
      action: 'update', id: user, password: 'changed-test-password',
    }, { Cookie: adminCookie, 'If-Match': '1' })
    expect(update.status).toBe(200)
    expect((await call('/sync', 'GET', undefined, headers)).status).toBe(401)
    expect((await call('/auth/login', 'POST', credentials)).status).toBe(401)
    expect((await call('/auth/login', 'POST', { ...credentials, password: 'changed-test-password' })).status).toBe(200)
  })

  it('serves /api/storage-status unconfigured-independent', async () => {
    const app = await startApp()
    const response = await app.call(`${app.baseUrl}/api/storage-status`)
    expect(response.status).toBe(200)
    expect(response.body).toMatchObject({ mode: 'server', configured: true, available: true })
  })

  it('login sets HttpOnly SameSite=Lax cookie without Secure on plain HTTP', async () => {
    const app = await startApp()
    const response = await app.call(`${app.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: PASSWORD }),
    })
    expect(response.status).toBe(200)
    expect(response.body).toEqual({ user: { id: 'admin', role: 'admin' } })
    expect(response.setCookie).toContain('HttpOnly')
    expect(response.setCookie).toContain('SameSite=Lax')
    expect(response.setCookie).toContain('Path=/')
    expect(response.setCookie).not.toContain('Secure')
  })

  it('login adds Secure when x-forwarded-proto is https', async () => {
    const app = await startApp()
    const response = await app.call(`${app.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-proto': 'https' },
      body: JSON.stringify({ password: PASSWORD }),
    })
    expect(response.setCookie).toContain('Secure')
  })

  it('full sync round-trip: login → PUT with cookie → GET returns state', async () => {
    const app = await startApp()
    const login = await app.call(`${app.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: PASSWORD }),
    })
    const cookie = (login.setCookie ?? '').split(';')[0]

    const put = await app.call(`${app.baseUrl}/api/sync`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie, 'If-Match': '0' },
      body: JSON.stringify(createEmptyUserState(0)),
    })
    expect(put.status).toBe(200)
    expect(put.body).toMatchObject({ revision: 1 })

    const get = await app.call(`${app.baseUrl}/api/sync`, { headers: { Cookie: cookie } })
    expect(get.body).toMatchObject({ empty: false, revision: 1 })
  })

  it('returns 409 conflict JSON with serverRevision on stale If-Match', async () => {
    const app = await startApp()
    const login = await app.call(`${app.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: PASSWORD }),
    })
    const cookie = (login.setCookie ?? '').split(';')[0]
    await app.call(`${app.baseUrl}/api/sync`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie, 'If-Match': '0' },
      body: JSON.stringify(createEmptyUserState(0)),
    })
    const stale = await app.call(`${app.baseUrl}/api/sync`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie, 'If-Match': '"0"' },
      body: JSON.stringify(createEmptyUserState(0)),
    })
    expect(stale.status).toBe(409)
    expect(stale.body).toMatchObject({ code: 'REVISION_CONFLICT', serverRevision: 1 })
  })

  it('rejects oversized bodies with 413 PAYLOAD_TOO_LARGE JSON', async () => {
    const app = await startApp()
    const login = await app.call(`${app.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: PASSWORD }),
    })
    const cookie = (login.setCookie ?? '').split(';')[0]
    const huge = { ...createEmptyUserState(0), searchHistory: [{ id: 'x', content: 'y'.repeat(3 * 1024 * 1024), createdAt: 1, updatedAt: 1 }] }
    const response = await app.call(`${app.baseUrl}/api/sync`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie, 'If-Match': '0' },
      body: JSON.stringify(huge),
    })
    expect(response.status).toBe(413)
    expect(response.body).toMatchObject({ code: 'PAYLOAD_TOO_LARGE' })
  })

  it('logout clears cookie with Max-Age=0', async () => {
    const app = await startApp()
    const response = await app.call(`${app.baseUrl}/api/auth/logout`, { method: 'POST' })
    expect(response.status).toBe(200)
    expect(response.setCookie).toContain('Max-Age=0')
    expect(response.setCookie).toContain('Expires=Thu, 01 Jan 1970')
  })

  it('unauthenticated sync GET returns 401 AUTH_REQUIRED', async () => {
    const app = await startApp()
    const response = await app.call(`${app.baseUrl}/api/sync`)
    expect(response.status).toBe(401)
    expect(response.body).toMatchObject({ code: 'AUTH_REQUIRED' })
  })
})
