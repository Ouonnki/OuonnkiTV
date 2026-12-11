# Proposal

## Why

服务端持久化已在 Docker 落地（数据卷 + 文件存储），但 Vercel 用户仍只能本地模式。Vercel 是除 Docker 外的主要部署方式之一；其 serverless 文件系统只读、实例无状态，Docker 的文件适配层不可移植，需要新的存储驱动与路由承载方式。用户已确认按部署方式逐个落地，本次为 Vercel。

## What Changes

- 新增 Upstash Redis 存储驱动 `UpstashRedisStorageAdapter`（`packages/persistence-core/src/storage/upstash-adapter.ts`）：裸 REST（fetch）不引入 SDK；revision 比较与写入在同一条 Lua EVAL 内完成，保证多函数实例并发下的 CAS 原子性；损坏值 fail-closed（STORAGE_UNAVAILABLE），不自动覆盖。
- 登录限流增加跨实例实现 `RedisLoginRateLimiter`：INCR + EXPIRE pipeline 固定窗口，任意函数实例共享计数；限流接口宽化为 `RateLimiterPort`（内存版行为不变，Docker 不受影响）。
- 新增 Vercel 路由 `api/[...path].ts`：复用平台无关 `createApiHandler`，适配 Vercel req/res（Cookie、If-Match、`x-forwarded-for`、`x-forwarded-proto`）；引用 persistence-core 预构建 dist，`/api/proxy` 静态路由优先不受影响。
- Cookie 序列化与 If-Match 解析下沉为 `services/api` 共享导出（Express 适配层复用，消除双平台重复）。
- 文档：`docs/deployment.md` Vercel 节新增服务端持久化（Upstash 一键集成步骤、数据/备份、回滚）、部署影响段落更新；`docs/configuration.md` 新增 `UPSTASH_REDIS_REST_URL/TOKEN` 变量说明。
- 前端零改动：`/api/storage-status` 探测协议不变。

## Capabilities

### Modified Capabilities

- `server-persistence`: Purpose 从「为 Docker 自托管部署提供」扩展为覆盖 Docker 与 Vercel 两种部署；「数据持久性与原子性」需求从 `/data` 卷文件存储泛化为按平台选择持久存储（Docker 文件原子写、Vercel Upstash Redis 原子 CAS）；新增 Vercel 部署支持需求。

## Impact

- 代码：`packages/persistence-core`（storage/auth/services/platform/index）、新增 `api/[...path].ts`；Docker（proxy-server.js、FileStorageAdapter、内存限流）行为不变。
- 文档：deployment.md、configuration.md。
- 风险：Upstash 免费层每日 1 万命令，同步防抖下单管理员足够；Vercel 函数请求体上限（4.5MB）高于状态上限（2MiB），无放大风险。
