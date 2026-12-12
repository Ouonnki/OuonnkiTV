/**
 * 平台无关持久化 API Handler。
 *
 * 输入输出为普通对象，不依赖 Express/Vercel/Netlify 类型；
 * 平台 Adapter 负责把各自的原生请求/响应转换为本文件的 ApiRequest/ApiResponse。
 */

import {
  CURRENT_SCHEMA_VERSION,
  createEmptyUserState,
  MAX_STATE_BYTES,
  validateUserState,
  type UserState,
} from '../domain/user-state'
import { passwordFingerprint, signSession, verifySession } from '../auth/session'
import { verifyPassword } from '../auth/password'
import type { RateLimiterPort } from '../auth/rate-limiter'
import { SESSION_TTL_SECONDS } from '../auth/constants'
import { StorageUnavailableError, type StorageAdapter } from '../storage/storage-adapter'
import {
  authorizedSources, manageMembers, memberById, memberByName, memberFingerprint,
  memberState, sessionMember, type MemberUser,
} from './members'

/** 原管理员保留原有标识和存储位置。 */
export const ADMIN_USER_ID = 'admin'
export const ADMIN_USER = { id: ADMIN_USER_ID, role: 'admin' } as const
type SessionUser = typeof ADMIN_USER | MemberUser
export const SESSION_COOKIE_NAME = 'oki_sync_session'

export interface ApiErrorBody {
  code: string
  message: string
  retryable: boolean
  serverRevision?: number
}

export type ApiResponseBody =
  | { mode: string; configured: boolean; available: boolean; driver: string; message?: string }
  | { user: SessionUser }
  | { authenticated: boolean; user?: SessionUser }
  | { revision: number; members: MemberUser[]; sources: { id: string; name: string }[] }
  | { success: true }
  | { empty: true; schemaVersion: number; revision: number }
  | { empty: false; schemaVersion: number; revision: number; updatedAt: string; state: UserState }
  | { revision: number; updatedAt: string }
  | ApiErrorBody

export interface ApiRequest {
  method: string
  path: string
  cookieHeader?: string | null
  /** 调用方所在的用户分区。与携带的 Cookie 不一致时拒绝读取或写入。 */
  expectedUser?: string | null
  /** PUT /api/sync 的 If-Match 头（十进制 revision） */
  ifMatch?: string | null
  body?: unknown
  ip?: string
  secure?: boolean
}

export interface ApiSetCookie {
  value: string
  maxAgeSeconds?: number
  httpOnly: boolean
  sameSite: 'Lax'
  secure: boolean
  path: '/'
  /** true 表示清除 Cookie（下发空值 + 立即过期） */
  clear?: boolean
}

export interface ApiResponse {
  status: number
  body: ApiResponseBody
  cookie?: ApiSetCookie
}

export interface PersistenceConfig {
  storage: StorageAdapter
  adminPasswordHash: string | null
  sessionSecret: string | null
  rateLimiter: RateLimiterPort
}

export function isPersistenceConfigured(config: PersistenceConfig): boolean {
  return Boolean(config.adminPasswordHash && config.sessionSecret)
}

function errorBody(code: string, message: string, retryable: boolean, extra?: { serverRevision: number }): ApiErrorBody {
  return { code, message, retryable, ...extra }
}

function parseCookies(header: string | null | undefined): Record<string, string> {
  const result: Record<string, string> = {}
  if (!header) return result
  for (const pair of header.split(';')) {
    const eq = pair.indexOf('=')
    if (eq <= 0) continue
    const name = pair.slice(0, eq).trim()
    const value = pair.slice(eq + 1).trim()
    if (name) result[name] = value
  }
  return result
}

/** 创建 API Handler；config 任一秘密缺失时仅 storage-status 可用（configured: false） */
export function createApiHandler(config: PersistenceConfig) {
  const configured = () => isPersistenceConfigured(config)

  async function requireSession(request: ApiRequest): Promise<ApiResponse | SessionUser> {
    if (!configured()) {
      return { status: 409, body: errorBody('STORAGE_NOT_CONFIGURED', '服务端持久化未配置', false) }
    }
    const adminHash = config.adminPasswordHash as string
    const token = parseCookies(request.cookieHeader)[SESSION_COOKIE_NAME]
    let user: SessionUser | undefined
    const verdict = await verifySession(config.sessionSecret as string, async subject => {
      if (subject === ADMIN_USER_ID) {
        user = ADMIN_USER
        return passwordFingerprint(adminHash)
      }
      const member = await memberById(config.storage, subject)
      if (!member) return null
      user = member
      return memberFingerprint(member, adminHash)
    }, token)
    if (!verdict.valid || !user) {
      return { status: 401, body: errorBody('AUTH_REQUIRED', '请重新登录', false) }
    }
    if ((request.expectedUser != null && request.expectedUser !== verdict.payload.sub) ||
      (verdict.payload.sub !== ADMIN_USER_ID && request.path !== '/auth/session' && !request.expectedUser)) {
      return { status: 401, body: errorBody('SESSION_CHANGED', '当前账号已切换，请重新登录', false) }
    }
    return user
  }

  // 限流与同步都可能访问外部存储。错误详情可能包含凭据、路径或上游响应。
  async function handle(request: ApiRequest): Promise<ApiResponse> {
    try {
      return await dispatch(request)
    } catch (error) {
      if (error instanceof StorageUnavailableError) {
        return { status: 503, body: errorBody('STORAGE_UNAVAILABLE', '存储不可用', true) }
      }
      return { status: 500, body: errorBody('INTERNAL_ERROR', '服务端内部错误', true) }
    }
  }

  async function dispatch(request: ApiRequest): Promise<ApiResponse> {
    const { method, path } = request

    if (path === '/storage-status' && method === 'GET') {
      if (!configured()) {
        return {
          status: 200,
          body: { mode: 'local', configured: false, available: false, driver: config.storage.driver ?? 'none' },
        }
      }
      const health = await config.storage.healthCheck()
      return {
        status: 200,
        body: {
          mode: 'server',
          configured: true,
          available: health.available,
          driver: health.driver,
          ...(!health.available ? { message: '存储健康检查失败，请检查存储配置与连接' } : {}),
        },
      }
    }

    if (path === '/auth/login' && method === 'POST') {
      if (!configured()) {
        return { status: 409, body: errorBody('STORAGE_NOT_CONFIGURED', '服务端持久化未配置', false) }
      }
      const ip = request.ip ?? 'unknown'
      if (await config.rateLimiter.isBlocked(ip)) {
        return {
          status: 429,
          body: errorBody('RATE_LIMITED', '登录失败次数过多，请稍后重试', true),
        }
      }
      const body = request.body as { username?: unknown; password?: unknown } | undefined
      if (!body || typeof body.password !== 'string' ||
        (body.username !== undefined && typeof body.username !== 'string')) {
        return { status: 400, body: errorBody('INVALID_CREDENTIALS', '请求缺少密码字段', false) }
      }
      const username = body.username?.trim() || ADMIN_USER_ID
      const admin = username.toLowerCase() === ADMIN_USER_ID
      const member = admin ? undefined : await memberByName(config.storage, username)
      const adminHash = config.adminPasswordHash as string
      const verdict = await verifyPassword(body.password, member?.passwordHash ?? adminHash)
      if (!verdict.valid || (!admin && !member)) {
        await config.rateLimiter.recordFailure(ip)
        return { status: 401, body: errorBody('INVALID_CREDENTIALS', '账号或密码错误', false) }
      }
      await config.rateLimiter.reset(ip)
      const fingerprint = member ? await memberFingerprint(member, adminHash) : await passwordFingerprint(adminHash)
      const user = member ? await sessionMember(config.storage, member) : ADMIN_USER
      const token = await signSession(config.sessionSecret as string, user.id, fingerprint)
      return {
        status: 200,
        body: { user },
        cookie: {
          value: token,
          maxAgeSeconds: SESSION_TTL_SECONDS,
          httpOnly: true,
          sameSite: 'Lax',
          secure: Boolean(request.secure),
          path: '/',
        },
      }
    }

    if (path === '/auth/logout' && method === 'POST') {
      if (!configured()) {
        return { status: 409, body: errorBody('STORAGE_NOT_CONFIGURED', '服务端持久化未配置', false) }
      }
      if (request.cookieHeader) {
        const account = await requireSession(request)
        if ('status' in account && 'code' in account.body && account.body.code === 'SESSION_CHANGED') return account
      }
      return {
        status: 200,
        body: { success: true },
        cookie: { value: '', httpOnly: true, sameSite: 'Lax', secure: Boolean(request.secure), path: '/', clear: true },
      }
    }

    if (path === '/auth/session' && method === 'GET') {
      if (!configured()) {
        return { status: 200, body: { authenticated: false } }
      }
      const account = await requireSession(request)
      if ('status' in account) {
        return { status: 200, body: { authenticated: false } }
      }
      const user = account.role === 'admin' ? ADMIN_USER : await sessionMember(config.storage, account)
      return { status: 200, body: { authenticated: true, user } }
    }

    if (path === '/auth/members' && (method === 'GET' || method === 'POST')) {
      const account = await requireSession(request)
      if ('status' in account) return account
      if (account.role !== 'admin') return { status: 403, body: errorBody('FORBIDDEN', '仅管理员可管理家庭成员', false) }
      return manageMembers(config.storage, request)
    }

    if (path === '/sync' && method === 'GET') {
      const account = await requireSession(request)
      if ('status' in account) return account
      const stored = await config.storage.getUserState(account.id)
      if (!stored && account.role === 'admin') {
        return { status: 200, body: { empty: true, schemaVersion: CURRENT_SCHEMA_VERSION, revision: 0 } }
      }
      const state = stored?.state ?? createEmptyUserState()
      return {
        status: 200,
        body: {
          empty: false,
          schemaVersion: state.schemaVersion,
          revision: state.revision,
          updatedAt: state.updatedAt,
          state: account.role === 'admin' ? state :
            memberState(state, account, await authorizedSources(config.storage, account), 'read'),
        },
      }
    }

    if (path === '/sync' && method === 'PUT') {
      const account = await requireSession(request)
      if ('status' in account) return account
      const revision = Number(request.ifMatch)
      if (!request.ifMatch || !/^\d+$/.test(request.ifMatch) || !Number.isSafeInteger(revision)) {
        return { status: 400, body: errorBody('INVALID_STATE_SCHEMA', '缺少有效的 If-Match revision 头', false) }
      }
      const serialized = JSON.stringify(request.body ?? null)
      if (new TextEncoder().encode(serialized).length > MAX_STATE_BYTES) {
        return {
          status: 413,
          body: errorBody('PAYLOAD_TOO_LARGE', '状态文档超过 2 MiB 上限，请清理历史或导出备份', false),
        }
      }
      const verdict = validateUserState(request.body)
      if (!verdict.ok) {
        const status = verdict.code === 'UNSUPPORTED_SCHEMA_VERSION' ? 428 : 400
        return { status, body: errorBody(verdict.code ?? 'INVALID_STATE_SCHEMA', verdict.message ?? '状态格式非法', false) }
      }
      const state = request.body as UserState
      const result = await config.storage.compareAndSetUserState({
        userId: account.id,
        expectedRevision: revision,
        state: account.role === 'admin' ? state :
          memberState(state, account, await authorizedSources(config.storage, account), 'write'),
      })
      if (result.ok) {
        return { status: 200, body: { revision: result.revision, updatedAt: result.updatedAt } }
      }
      if (result.reason === 'revision_conflict') {
        return {
          status: 409,
          body: errorBody('REVISION_CONFLICT', '服务端状态已被其他设备更新', true, {
            serverRevision: result.serverRevision,
          }),
        }
      }
      return { status: 503, body: errorBody('STORAGE_UNAVAILABLE', '存储不可用', true) }
    }

    if (path === '/sync' && method === 'DELETE') {
      const account = await requireSession(request)
      if ('status' in account) return account
      await config.storage.deleteUserState(account.id)
      return { status: 200, body: { success: true } }
    }

    return { status: 404, body: errorBody('NOT_FOUND', '接口不存在', false) }
  }

  return { handle, configured }
}

/** If-Match: "3" 或 3 都接受；平台适配层共用 */
export function parseIfMatchHeader(value: string | string[] | null | undefined): string | null {
  if (!value || Array.isArray(value)) return null
  const match = /^(?:"(\d+)"|(\d+))$/.exec(value.trim())
  return match?.[1] ?? match?.[2] ?? null
}

/** 序列化会话 Cookie；平台适配层共用 */
export function serializeSessionCookie(name: string, cookie: ApiSetCookie): string {
  const parts = [`${name}=${cookie.value}`]
  if (cookie.clear) {
    parts.push('Max-Age=0', 'Expires=Thu, 01 Jan 1970 00:00:00 GMT')
  } else if (cookie.maxAgeSeconds !== undefined) {
    parts.push(`Max-Age=${cookie.maxAgeSeconds}`)
  }
  parts.push(`Path=${cookie.path}`)
  if (cookie.httpOnly) parts.push('HttpOnly')
  if (cookie.sameSite) parts.push(`SameSite=${cookie.sameSite}`)
  if (cookie.secure) parts.push('Secure')
  return parts.join('; ')
}
