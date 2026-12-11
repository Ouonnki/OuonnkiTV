/**
 * Vercel Serverless Function：服务端持久化路由（storage-status / auth/* / sync）。
 * vercel.json 把 /api/storage-status、/api/auth/*、/api/sync rewrite 到 /api/persistence
 * （Vercel 中 rewrites 先于 dynamic [...path] function 匹配，function 收到的 req.url 仍是原始路径）。
 * 引用 persistence-core 预构建 dist（prebuild 在 pnpm build 前产出），不依赖 TS 源文件转译。
 */

import {
  UpstashRedisStorageAdapter,
  UpstashRestClient,
  RedisLoginRateLimiter,
  createApiHandler,
  parseIfMatchHeader,
  serializeSessionCookie,
  SESSION_COOKIE_NAME,
} from '../packages/persistence-core/dist/index.js'

/** 替代 @vercel/node 类型包；JSON 请求体由 @vercel/node 预解析进 body */
interface VercelRequest {
  method?: string
  url?: string
  headers: Record<string, string | string[] | undefined>
  body?: unknown
}

interface VercelResponse {
  setHeader(name: string, value: string): void
  status(code: number): { json(body: unknown): void }
}

// 优先 Upstash 标准名；Vercel Marketplace 一键集成注入的是 KV_REST_API_* 名
const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || ''
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || ''

const redis = new UpstashRestClient(REDIS_URL, REDIS_TOKEN)
const { handle } = createApiHandler({
  storage: new UpstashRedisStorageAdapter(redis),
  adminPasswordHash: process.env.ADMIN_PASSWORD_HASH || null,
  sessionSecret: process.env.SESSION_SECRET || null,
  rateLimiter: new RedisLoginRateLimiter(redis),
})

function firstHeader(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) return value[0] ?? null
  return value ?? null
}

function clientIp(headers: Record<string, string | string[] | undefined>): string {
  const forwarded = firstHeader(headers['x-forwarded-for'])
  if (forwarded) return forwarded.split(',')[0].trim()
  return firstHeader(headers['x-real-ip']) ?? 'unknown'
}

export default async function persistenceHandler(req: VercelRequest, res: VercelResponse) {
  // req.url 形如 /api/auth/login（含 query），去掉前缀得到 ApiRequest.path
  const path = (req.url || '').split('?')[0].replace(/^\/api/, '') || '/'
  let response
  try {
    response = await handle({
      method: (req.method || 'GET').toUpperCase(),
      path,
      cookieHeader: firstHeader(req.headers.cookie),
      ifMatch: parseIfMatchHeader(firstHeader(req.headers['if-match'])),
      body: req.body,
      ip: clientIp(req.headers),
      secure: firstHeader(req.headers['x-forwarded-proto']) === 'https',
    })
  } catch {
    response = {
      status: 500,
      body: { code: 'INTERNAL_ERROR', message: '服务端内部错误', retryable: true },
    }
  }
  if (response.cookie) {
    res.setHeader('Set-Cookie', serializeSessionCookie(SESSION_COOKIE_NAME, response.cookie))
  }
  res.status(response.status).json(response.body)
}
