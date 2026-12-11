# Tasks

## 1. 存储与限流核心

- [x] 1.1 `packages/persistence-core/src/storage/upstash-adapter.ts`：`UpstashRestClient`（REST/pipeline）+ `UpstashRedisStorageAdapter`（Lua 原子 CAS、损坏 fail-closed、healthCheck driver=`upstash-redis`）
- [x] 1.2 `auth/rate-limiter.ts`：新增 `RateLimiterPort` 与 `RedisLoginRateLimiter`（INCR+EXPIRE pipeline 固定窗口）；`LoginRateLimiter` implements 端口，行为不变；`services/api.ts` 限流调用统一 await
- [x] 1.3 单测 `upstash-adapter.test.ts`：mock fetch 覆盖 REST 错误/网络失败、状态往返、损坏拒绝、CAS 成功/冲突、healthCheck、限流计数与 pipeline 形态（84 项全过）

## 2. 平台适配层

- [x] 2.1 `services/api.ts` 导出 `parseIfMatchHeader`/`serializeSessionCookie`；`platform/express.ts` 改用共享 helper，删除本地重复实现
- [x] 2.2 `api/[...path].ts`：Vercel catch-all 适配（Cookie/If-Match/XFF/协议头、500 兜底），引用 persistence-core dist；`/api/proxy.ts` 不动
- [x] 2.3 `index.ts` 导出新符号（UpstashRestClient、UpstashRedisStorageAdapter、RedisLoginRateLimiter、RateLimiterPort、共享 helper）

## 3. 文档

- [x] 3.1 `docs/deployment.md`：Vercel 节新增「服务端持久化（可选）」（Upstash 一键/手动开通、env 配置、数据/备份/回滚）；部署影响段落改为 Docker 与 Vercel 双支持
- [x] 3.2 `docs/configuration.md`：服务端持久化变量表新增 `UPSTASH_REDIS_REST_URL/TOKEN`，前缀例外说明更新

## 4. 验证

- [x] 4.1 `pnpm vitest run`（persistence-core）：84 passed
- [x] 4.2 根 `pnpm lint` / `pnpm build` 通过（prebuild 产出 dist，Vercel 构建顺序成立）
- [x] 4.3 Vercel 线上冒烟：Upstash KV 集成注入凭据 + `ADMIN_PASSWORD_HASH`/`SESSION_SECRET` 配置后，preview 部署全链路通过——`storage-status` 返回 `driver: upstash-redis`、登录、GET/PUT/DELETE sync（真实 Lua CAS：写入 revision:1、过期 revision 409 冲突、删除后 empty）、logout 清 Cookie、5 次错误密码后正确密码被 `RATE_LIMITED` 429（跨实例 Redis 限流）。线上验证中发现并修复两处 Vercel 平台问题：rewrites 先于 dynamic function（改用 vercel.json 显式 rewrite 到 api/persistence.ts）、Upstash pipeline 需打 `/pipeline` 端点。
