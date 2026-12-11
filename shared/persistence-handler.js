/**
 * Vercel Serverless 持久化处理器（/api/storage-status、/api/auth/*、/api/sync 共用）。
 * 使用 JS 文件确保 Serverless 运行时可直接解析，不依赖 TS 源文件转译（同 shared/proxy-core.js 先例）。
 * 注意：Vercel 路由中 vercel.json rewrites 先于 dynamic（[...path]）function 匹配，
 * 因此各路由必须由 api/ 下显式文件承载，本文件只提供共享 handler。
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

function firstHeader(value) {
  if (Array.isArray(value)) return value[0] ?? null
  return value ?? null
}

function clientIp(headers) {
  const forwarded = firstHeader(headers['x-forwarded-for'])
  if (forwarded) return forwarded.split(',')[0].trim()
  return firstHeader(headers['x-real-ip']) ?? 'unknown'
}

export default async function persistenceHandler(req, res) {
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
