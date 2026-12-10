/**
 * Express 平台 Adapter：把 Express 请求/响应转换为平台无关 ApiRequest/ApiResponse。
 * 运行时 express 由宿主环境提供（peerDependency）。
 */

import express from 'express'
import type { Request, Response } from 'express'

import { MAX_STATE_BYTES } from '../domain/user-state'
import {
  SESSION_COOKIE_NAME,
  createApiHandler,
  type ApiRequest,
  type ApiSetCookie,
  type PersistenceConfig,
} from '../services/api'

/** 挂载到 `/api` 的 Express 中间件 */
export function createPersistenceMiddleware(config: PersistenceConfig) {
  const { handle } = createApiHandler(config)
  // 2 MiB 上限与 services 层 MAX_STATE_BYTES 对齐；多余部分直接在解析层拒绝
  const jsonParser = express.json({ limit: MAX_STATE_BYTES })

  return (req: Request, res: Response): void => {
    jsonParser(req, res, (parseError?: Error & { type?: string }) => {
      if (parseError) {
        const tooLarge = parseError.type === 'entity.too.large'
        res.status(tooLarge ? 413 : 400).json({
          code: tooLarge ? 'PAYLOAD_TOO_LARGE' : 'INVALID_STATE_SCHEMA',
          message: tooLarge ? '请求体超过大小上限' : '请求体不是合法 JSON',
          retryable: false,
        })
        return
      }

      const request: ApiRequest = {
        method: req.method.toUpperCase(),
        path: req.path,
        cookieHeader: req.headers.cookie ?? null,
        ifMatch: parseIfMatch(req.headers['if-match']),
        body: req.body,
        ip: req.ip ?? req.socket.remoteAddress ?? 'unknown',
        secure: isSecureRequest(req),
      }

      handle(request)
        .then(response => {
          if (response.cookie) {
            res.setHeader('Set-Cookie', serializeCookie(SESSION_COOKIE_NAME, response.cookie))
          }
          res.status(response.status).json(response.body)
        })
        .catch(() => {
          res.status(500).json({
            code: 'INTERNAL_ERROR',
            message: '服务端内部错误',
            retryable: true,
          })
        })
    })
  }
}

/** If-Match: "3" 或 3 都接受 */
function parseIfMatch(value: string | string[] | undefined): string | null {
  if (!value || Array.isArray(value)) return null
  const trimmed = value.trim().replace(/^"|"$/g, '')
  return trimmed || null
}

function isSecureRequest(req: Request): boolean {
  if (req.secure) return true
  const proto = req.headers['x-forwarded-proto']
  if (Array.isArray(proto)) return proto[0] === 'https'
  return proto === 'https'
}

function serializeCookie(name: string, cookie: ApiSetCookie): string {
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
