import { RedisLoginRateLimiter } from '../auth/rate-limiter'
import { UpstashRedisStorageAdapter, UpstashRestClient } from '../storage/upstash-adapter'
import { createApiHandler } from './api'

/** 三个 Serverless 平台共用配置。KV_REST_API_* 为 Vercel Marketplace 的变量名。 */
export function createUpstashApiHandler(env: Record<string, string | undefined>) {
  // 两套凭据按组选择，防止把一个数据库的令牌发送到另一个地址。
  let url = env.UPSTASH_REDIS_REST_URL?.trim() || ''
  let token = env.UPSTASH_REDIS_REST_TOKEN?.trim() || ''
  if (!url && !token) {
    url = env.KV_REST_API_URL?.trim() || ''
    token = env.KV_REST_API_TOKEN?.trim() || ''
  }
  const redis = new UpstashRestClient(url, token)
  // 缺少存储凭据时关闭认证与同步，避免向空地址发请求。
  return createApiHandler({
    storage: new UpstashRedisStorageAdapter(redis),
    rateLimiter: new RedisLoginRateLimiter(redis),
    adminPasswordHash: url && token ? env.ADMIN_PASSWORD_HASH?.trim() || null : null,
    sessionSecret: env.SESSION_SECRET?.trim() || null,
  })
}
