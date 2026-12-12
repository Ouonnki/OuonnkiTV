import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { hashPassword } from '../auth/password'
import { LoginRateLimiter } from '../auth/rate-limiter'
import { createEmptyUserState, type UserState } from '../domain/user-state'
import { FileStorageAdapter } from '../storage/file-adapter'
import { SESSION_COOKIE_NAME, createApiHandler, type ApiRequest, type PersistenceConfig } from './api'
import { authorizedSources } from './members'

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
  it('成员不能获得旧位置订阅授权，稳定订阅与手动源不受影响', async () => {
    const config = await makeConfig()
    const handle = createApiHandler(config).handle
    const cookieHeader = `${SESSION_COOKIE_NAME}=${await login(handle)}`
    const legacy = 'sub:family:0'
    const stable = 'sub:family:v2-f48049a2-ead0-54dc-924f-eaa2e237a2ac'
    const manual = 'manual:0'
    const videoSources = [legacy, stable, manual].map(id => ({ id, name: id, url: 'https://source.example', isEnabled: true }))
    await handle(req({ path: '/sync', method: 'PUT', ifMatch: '0', cookieHeader, body: { ...state(), videoSources } }))
    const path = '/auth/members'
    const sources = [stable, manual].map(id => ({ id, name: id }))
    expect((await handle(req({ path, cookieHeader }))).body).toMatchObject({ sources })
    const credentials = { username: 'family', password: 'family-test-password' }
    const manage = (body: unknown, ifMatch = '0') => handle(req({ path, method: 'POST', ifMatch, cookieHeader, body }))
    expect(await manage({ ...credentials, action: 'create', sourceIds: [legacy] }))
      .toMatchObject({ status: 400, body: { message: expect.stringContaining('刷新订阅') } })
    const created = await manage({ ...credentials, action: 'create', sourceIds: [stable, manual] })
    expect(created).toMatchObject({ status: 200, body: { sources, revision: 1 } })
    const id = (created.body as { members: { id: string }[] }).members[0].id
    expect((await manage({ action: 'update', id, sourceIds: [legacy, stable] }, '1')).status).toBe(400)
    const priorGrant = await authorizedSources(config.storage, {
      id, role: 'member', username: credentials.username, sourceIds: [legacy, stable, manual], blockedKeywords: [],
    })
    expect(priorGrant.map(source => source.id)).toEqual([stable, manual])
    const auth = await handle(req({ path: '/auth/login', method: 'POST', body: credentials }))
    expect(auth.body).toMatchObject({ user: { sourceIds: [stable, manual] } })
  })

  it('成员配置由管理员版本化管理，禁止重复账号、越权分配、陈旧修改与无密码创建', async () => {
    const config = await makeConfig()
    const handler = createApiHandler(config).handle
    const cookieHeader = `${SESSION_COOKIE_NAME}=${await login(handler)}`
    const path = '/auth/members'
    const create = { action: 'create', username: 'Ada', password: 'example-child-secret' }
    const manage = (body: unknown, ifMatch = '0') =>
      handler(req({ path, method: 'POST', cookieHeader, ifMatch, body }))
    expect((await handler(req({ path }))).status).toBe(401)
    expect((await handler(req({ path, cookieHeader }))).body).toEqual({ members: [], revision: 0, sources: [] })
    for (const invalid of [
      { username: 'Admin' }, { username: ' ' }, { password: '' }, { password: 'x' },
      { username: 'a/b' }, { sourceIds: ['disabled'] }, { blockedKeywords: [null] },
    ]) {
      expect((await manage({ ...create, ...invalid })).status).toBe(400)
    }
    const saved = await manage(create)
    expect(saved.status).toBe(200)
    expect(JSON.stringify(saved.body)).not.toMatch(/password|pbkdf2|secret/i)
    expect(await manage({ ...create, username: 'ADA' }, '1')).toMatchObject({ status: 409, body: { code: 'USERNAME_TAKEN' } })
    expect(await manage({ ...create, username: 'bob' })).toMatchObject({ status: 409, body: { serverRevision: 1 } })
    const member = (saved.body as { members: { id: string }[] }).members[0]
    const attempts = await Promise.all([
      manage({ action: 'update', id: member.id, username: '编辑一' }, '1'),
      manage({ action: 'update', id: member.id, username: '编辑二' }, '1'),
    ])
    expect(attempts.map(response => response.status).sort()).toEqual([200,409])
    expect((await manage({ action: 'delete', id: 'admin' }, '2')).status).toBe(404)
  })

  it('登录和同步按成员隔离，服务器只存源启停偏好并按最新授权生成源列表', async () => {
    const config = await makeConfig()
    const handler = createApiHandler(config).handle
    const admin = `${SESSION_COOKIE_NAME}=${await login(handler)}`
    const source = { id: 'public', url: 'https://a.example', name: '甲', isEnabled: true }
    const denied = { id: 'denied', url: 'https://b.example', name: '乙', isEnabled: true }
    const disabled = { ...denied, id: 'disabled', isEnabled: false }
    const owner = { ...state(), videoSources: [source, denied, disabled], settings: { system: { tmdbApiToken: 'owner-token' } } }
    await handler(req({ path: '/sync', method: 'PUT', ifMatch: '0', body: owner, cookieHeader: admin }))
    const create = async (username: string, revision: number) => {
      const credentials = { username, password: 'fixture-password' }
      const response = await handler(req({
        path: '/auth/members', method: 'POST', cookieHeader: admin, ifMatch: String(revision),
        body: { ...credentials, action: 'create', sourceIds: ['public'], blockedKeywords: ['敏感', 'Block'] },
      }))
      expect(response.body).toMatchObject({ sources: [{ id: 'public', name: '甲' }, { id: 'denied', name: '乙' }] })
      const auth = await handler(req({ path: '/auth/login', method: 'POST', body: credentials }))
      expect(auth.body).toMatchObject({ user: { role: 'member', username, sourceIds: ['public'], blockedKeywords: ['敏感','Block'] } })
      const id = (auth.body as { user: { id: string } }).user.id
      return { cookieHeader: `${SESSION_COOKIE_NAME}=${auth.cookie?.value}`, expectedUser: id }
    }
    const a = await create('甲用户', 0)
    const b = await create('乙用户', 1)
    expect(a.expectedUser).not.toBe(b.expectedUser)
    const get = async (user: typeof a) => {
      const response = await handler(req({ path: '/sync', ...user }))
      expect(response.status).toBe(200)
      return (response.body as { state: UserState }).state
    }
    expect(await get(a)).toMatchObject({ revision: 0, videoSources: [source], favorites: [] })
    expect(JSON.stringify(await get(a))).not.toContain('owner-token')
    const memberState = {
      ...state(),
      subscriptions: [{ id: 'forged' }],
      videoSources: [{ ...source, isEnabled: false, url: 'https://wrong.example' }, denied, disabled],
      tombstones: [{ id: 'src:public', deletedAt: 100 }],
      favorites: [
        { id: 'safe', sourceType: 'cms', addedAt: 1, updatedAt: 1, media: { sourceCode: 'public', vodName: '可见' } },
        { id: 'keyword', sourceType: 'tmdb', addedAt: 1, updatedAt: 1, media: { title: '含敏感词' } },
        { id: 'other', sourceType: 'cms', addedAt: 1, updatedAt: 1, media: { sourceCode: 'denied' } },
      ],
      searchHistory: ['关键词','BLOCKED'].map(content => ({id: content, content, createdAt: 1, updatedAt: 1})),
      viewingHistory: ['public','denied'].map(sourceCode => ({
        recordType: 'cms', title: '进度', sourceCode, episodeIndex: 0, vodId: '111', timestamp: 1, playbackPosition: 49, duration: 90,
      })),
    }
    const put = await handler(req({ path: '/sync', method: 'PUT', body: memberState, ifMatch: '0', ...a }))
    expect(put.status).toBe(200)
    expect((await config.storage.getUserState(a.expectedUser))?.state.videoSources).toEqual([{ id: 'public', isEnabled: false }])
    expect(await get(a)).toMatchObject({
      revision: 1, videoSources: [{ ...source, isEnabled: false }], subscriptions: [], tombstones: [],
      favorites: [{ id: 'safe' }], searchHistory: [{ content: '关键词' }], viewingHistory: [{ playbackPosition: 49 }],
    })
    for (const method of ['GET','PUT','DELETE']) {
      for (const expectedUser of [undefined, a.expectedUser, 'admin']) {
        const response = await handler(req({ ...b, path: '/sync', method, body: memberState, ifMatch: '0', expectedUser }))
        expect(response).toMatchObject({ status: 401, body: { code: 'SESSION_CHANGED' } })
      }
    }
    expect(await get(b)).toMatchObject({ revision: 0, favorites: [], viewingHistory: [], searchHistory: [] })
    expect((await handler(req({ path: '/auth/members', ...b }))).status).toBe(403)
    expect((await handler(req({ path: '/sync', method: 'PUT', cookieHeader: admin, expectedUser: b.expectedUser }))).status).toBe(401)
    expect((await handler(req({
      path: '/sync', method: 'PUT', ifMatch: '1', cookieHeader: admin,
      body: { ...owner, videoSources: [{ ...source, isEnabled: false }] },
    }))).status).toBe(200)
    expect(await get(a)).toMatchObject({ revision: 1, videoSources: [], favorites: [], viewingHistory: [] })
    const changed = await handler(req({
      path: '/auth/members', method: 'POST', cookieHeader: admin, ifMatch: '2',
      body: { action: 'update', id: a.expectedUser, sourceIds: [], blockedKeywords: [] },
    }))
    expect(changed.status).toBe(200)
    expect((await handler(req({ path: '/auth/session', ...a }))).body).toEqual({ authenticated: false })
    expect((await handler(req({ path: '/sync', ...a }))).status).toBe(401)
    expect((await handler(req({ path: '/auth/session', ...b }))).body).toMatchObject({ authenticated: true, user: { sourceIds: [] } })
    await handler(req({
      path: '/auth/members', method: 'POST', cookieHeader: admin, ifMatch: '3',
      body: { action: 'delete', id: a.expectedUser },
    }))
    expect(await config.storage.getUserState(a.expectedUser)).toBeNull()
    expect((await handler(req({
      path: '/auth/login', method: 'POST', body: { username: '甲用户', password: 'fixture-password' },
    }))).status).toBe(401)
  })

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
