# Design

## Context

`persistence-core` 的 `createApiHandler` 已平台无关（ApiRequest/ApiResponse 普通对象），Docker 仅通过 `platform/express.ts` 薄适配接入。Vercel serverless 的两个硬约束决定方案形态：文件系统只读（FileStorageAdapter 不可用）、实例无状态且频繁冷启动（内存登录限流失效）。

## Goals / Non-Goals

- Goals: Vercel 用户获得与 Docker 一致的同步能力；Docker 行为零变化；前端零改动。
- Non-Goals: 不改同步协议与前端 syncClient；不做 Cloudflare Pages / Netlify（无持久 KV 语义，后续单独评估）；不引入 Upstash SDK。

## Decisions

1. **存储选 Upstash Redis**（用户已拍板）：Vercel Marketplace 一键集成，REST API 无连接池问题，免费层 256MB/1 万命令每日对单管理员足够。否决 Vercel Blob（无条件写，CAS 有竞态）与 Neon Postgres（需 schema 与连接管理，单用户过重）。
2. **裸 REST 客户端**（`UpstashRestClient`，fetch）：不引依赖；CAS 用 Lua EVAL 在 Redis 侧原子完成「读 revision → 比较 → 写入」，替代 FileStorageAdapter 的进程内 promise 串行化。损坏值 fail-closed，与文件版隔离策略对齐（文件版保留 `.corrupt` 证据，Redis 版不可重命名，直接拒绝读写）。
3. **路由 `api/[...path].ts` catch-all**：Vercel 每路径一个 function，静态 `api/proxy.ts` 优先匹配不受影响；不需要改 `vercel.json`（functions 优先于 rewrites，`/api/proxy` 已验证该机制）。引用 `packages/persistence-core/dist/index.js`（`prebuild` 在 `pnpm build` 前产出），与 `api/proxy.ts` 引 `shared/proxy-core.js` 同一惯例，不依赖 TS 转译。
4. **限流跨实例**（方案 A，用户已拍板）：`RedisLoginRateLimiter` 固定窗口 INCR+EXPIRE 走单条 pipeline（防 INCR 后留无 TTL key）；接口宽化为 `RateLimiterPort`（`boolean | Promise<boolean>`），内存版与 Docker 用法不变，services 层统一 await。
5. **共享 helper 下沉**：`parseIfMatchHeader`/`serializeSessionCookie` 移入 `services/api.ts` 导出，Express 与 Vercel 适配层复用，消除双平台重复。
6. **环境变量**：`UPSTASH_REDIS_REST_URL/TOKEN`（一键集成自动注入）+ 既有 `ADMIN_PASSWORD_HASH`/`SESSION_SECRET`；未配置时 handler 返回 `configured:false`，前端回退本地模式，与现状一致。

## Risks / Trade-offs

- Upstash REST 每请求一个 HTTPS 往返，冷启动叠加 ~50-100ms；同步为后台防抖路径，用户无感。
- 状态超 2MiB 时 413（与 Docker 一致）；Upstash 单值上限 512MB，远高于该限制。
- EVAL 里 cjson 解析损坏值会整体报错 → 归为 STORAGE_UNAVAILABLE，fail-closed 达成。

## Migration Plan

纯新增，无迁移。Docker 与其他部署方式不改任何代码；Vercel 用户按 deployment.md 配置 4 个环境变量后 Redeploy 生效，删除变量即回滚（Redis 数据保留）。
