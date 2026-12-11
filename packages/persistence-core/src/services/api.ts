/**
 * 平台无关持久化 API Handler。
 *
 * 输入输出为普通对象，不依赖 Express/Vercel/Netlify 类型；
 * 平台 Adapter 负责把各自的原生请求/响应转换为本文件的 ApiRequest/ApiResponse。
 */

import {
  CURRENT_SCHEMA_VERSION,
  MAX_STATE_BYTES,
  validateUserState,
  type UserState,
} from '../domain/user-state'
import { passwordFingerprint, signSession, verifySession } from '../auth/session'
import { verifyPassword } from '../auth/password'
import type { RateLimiterPort } from '../auth/rate-limiter'
import { SESSION_TTL_SECONDS } from '../auth/constants'
import { StorageUnavailableError, type StorageAdapter } from '../storage/storage-adapter'

/** 单管理员固定用户 */
export const ADMIN_USER_ID = 'admin'
export const ADMIN_USER = { id: ADMIN_USER_ID, role: 'admin' }
export const SESSION_COOKIE_NAME = 'oki_sync_session'

export interface ApiErrorBody {
  code: string
  message: string
  retryable: boolean
  serverRevision?: number
}

export type ApiResponseBody =
  | { mode: string; configured: boolean; available: boolean; driver: string; message?: string }
  | { user: { id: string; role: string } }
  | { authenticated: boolean; user?: { id: string; role: string } }
  | { success: true }
  | { empty: true; schemaVersion: number; revision: number }
  | { empty: false; schemaVersion: number; revision: number; updatedAt: string; state: UserState }
  | { revision: number; updatedAt: string }
  | ApiErrorBody

export interface ApiRequest {
  method: string
  path: string
  cookieHeader?: string | null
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

  async function requireSession(request: ApiRequest): Promise<ApiResponse | null> {
    if (!configured()) {
      return { status: 409, body: errorBody('STORAGE_NOT_CONFIGURED', '服务端持久化未配置', false) }
    }
    const fingerprint = await passwordFingerprint(config.adminPasswordHash as string)
    const token = parseCookies(request.cookieHeader)[SESSION_COOKIE_NAME]
    const verdict = await verifySession(config.sessionSecret as string, fingerprint, token)
    if (!verdict.valid) {
      return { status: 401, body: errorBody('AUTH_REQUIRED', '需要管理员登录', false) }
    }
    return null
  }

  async function handleStorageError(fn: () => Promise<ApiResponse>): Promise<ApiResponse> {
    try {
      return await fn()
    } catch (error) {
      if (error instanceof StorageUnavailableError) {
        return { status: 503, body: errorBody('STORAGE_UNAVAILABLE', error.message, true) }
      }
      const message = error instanceof Error ? error.message : 'internal error'
      // 不回传堆栈与内部细节
      return { status: 500, body: errorBody('INTERNAL_ERROR', message, true) }
    }
  }

  async function handle(request: ApiRequest): Promise<ApiResponse> {
    const { method, path } = request

    if (path === '/storage-status' && method === 'GET') {
      if (!configured()) {
        return {
          status: 200,
          body: { mode: 'local', configured: false, available: false, driver: config.storage ? 'file' : 'none' },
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
          ...(health.message ? { message: health.message } : {}),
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
      const body = request.body as { password?: unknown } | undefined
      if (!body || typeof body.password !== 'string') {
        return { status: 400, body: errorBody('INVALID_CREDENTIALS', '请求缺少密码字段', false) }
      }
      const verdict = await verifyPassword(body.password, config.adminPasswordHash as string)
      if (!verdict.valid) {
        await config.rateLimiter.recordFailure(ip)
        return { status: 401, body: errorBody('INVALID_CREDENTIALS', '密码错误', false) }
      }
      await config.rateLimiter.reset(ip)
      const fingerprint = await passwordFingerprint(config.adminPasswordHash as string)
      const token = await signSession(config.sessionSecret as string, ADMIN_USER_ID, fingerprint)
      return {
        status: 200,
        body: { user: ADMIN_USER },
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
      const denied = await requireSession(request)
      if (denied) {
        return { status: 200, body: { authenticated: false } }
      }
      return { status: 200, body: { authenticated: true, user: ADMIN_USER } }
    }

    if (path === '/sync' && method === 'GET') {
      const denied = await requireSession(request)
      if (denied) return denied
      return handleStorageError(async () => {
        const stored = await config.storage.getUserState(ADMIN_USER_ID)
        if (!stored) {
          return { status: 200, body: { empty: true, schemaVersion: CURRENT_SCHEMA_VERSION, revision: 0 } }
        }
        return {
          status: 200,
          body: {
            empty: false,
            schemaVersion: stored.state.schemaVersion,
            revision: stored.revision,
            updatedAt: stored.updatedAt,
            state: stored.state,
          },
        }
      })
    }

    if (path === '/sync' && method === 'PUT') {
      const denied = await requireSession(request)
      if (denied) return denied
      const revision = Number(request.ifMatch)
      if (!Number.isInteger(revision) || revision < 0) {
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
      return handleStorageError(async () => {
        const result = await config.storage.compareAndSetUserState({
          userId: ADMIN_USER_ID,
          expectedRevision: revision,
          state: request.body as UserState,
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
      })
    }

    if (path === '/sync' && method === 'DELETE') {
      const denied = await requireSession(request)
      if (denied) return denied
      return handleStorageError(async () => {
        await config.storage.deleteUserState(ADMIN_USER_ID)
        return { status: 200, body: { success: true } }
      })
    }

    return { status: 404, body: errorBody('NOT_FOUND', '接口不存在', false) }
  }

  return { handle, configured }
}

/** If-Match: "3" 或 3 都接受；平台适配层共用 */
export function parseIfMatchHeader(value: string | string[] | undefined): string | null {
  if (!value || Array.isArray(value)) return null
  const trimmed = value.trim().replace(/^"|"$/g, '')
  return trimmed || null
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
