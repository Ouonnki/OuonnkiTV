// 仅引入 Web 运行时可用的模块，避免打包主入口中的 Express 和 node:fs。
import { MAX_STATE_BYTES } from '../domain/user-state'
import { parseIfMatchHeader, serializeSessionCookie, SESSION_COOKIE_NAME } from '../services/api'
import { createUpstashApiHandler } from '../services/upstash'

const NO_STORE = { 'Cache-Control': 'no-store' }

function invalidBody(tooLarge: boolean): Response {
  return Response.json(
    {
      code: tooLarge ? 'PAYLOAD_TOO_LARGE' : 'INVALID_STATE_SCHEMA',
      message: tooLarge ? '请求体超过大小上限' : '请求体不是合法 JSON',
      retryable: false,
    },
    { status: tooLarge ? 413 : 400, headers: NO_STORE },
  )
}

/** 按实际字节数限制分块上传，避免在解析 JSON 前缓冲无限大的请求。 */
async function readJson(request: Request): Promise<{ body: unknown } | Response> {
  if (Number(request.headers.get('Content-Length')) > MAX_STATE_BYTES) return invalidBody(true)
  if (!request.body) return { body: undefined }

  const reader = request.body.getReader()
  const decoder = new TextDecoder()
  let bytes = 0
  let text = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > MAX_STATE_BYTES) {
        await reader.cancel()
        return invalidBody(true)
      }
      text += decoder.decode(value, { stream: true })
    }
    text += decoder.decode()
    return { body: text ? JSON.parse(text) : undefined }
  } catch {
    return invalidBody(false)
  } finally {
    reader.releaseLock()
  }
}

/** Pages 与 Netlify 都提供标准 Request，IP 由各平台的可信来源提供。 */
export async function handlePersistenceRequest(
  request: Request,
  env: Record<string, string | undefined>,
  ip: string | null,
): Promise<Response> {
  const api = createUpstashApiHandler(env)
  const url = new URL(request.url)
  const path = url.pathname.replace(/^\/api\//, '/')
  const { method, headers } = request
  let body: unknown
  if (
    api.configured() &&
    ((method === 'POST' && (path === '/auth/login' || path === '/auth/members')) ||
      (method === 'PUT' && path === '/sync'))
  ) {
    const result = await readJson(request)
    if (result instanceof Response) return result
    body = result.body
  }

  const response = await api.handle({
    method,
    path,
    body,
    cookieHeader: headers.get('Cookie'),
    expectedUser: headers.get('X-Oki-User'),
    ifMatch: parseIfMatchHeader(headers.get('If-Match')),
    ip: ip || 'unknown',
    secure: url.protocol === 'https:',
  })
  const responseHeaders = new Headers(NO_STORE)
  if (response.cookie) {
    responseHeaders.set('Set-Cookie', serializeSessionCookie(SESSION_COOKIE_NAME, response.cookie))
  }
  return Response.json(response.body, { status: response.status, headers: responseHeaders })
}
