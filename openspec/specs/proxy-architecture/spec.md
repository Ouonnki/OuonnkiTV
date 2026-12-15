# 跨平台代理架构 Specification

## Purpose

为 CMS 视频 API 的浏览器跨域请求提供统一代理通道。五个部署环境（Vercel、Cloudflare、Netlify、本地开发、Docker）共享同一份核心逻辑，杜绝各环境行为漂移，是应用「本地优先 + 一键部署」目标的网络基础设施。

## Requirements

### Requirement: 五环境共享核心逻辑

代理核心逻辑 SHALL 集中在 `shared/proxy-core.js`（纯 JS，Serverless 运行时直接解析，不依赖 TS 转译），由以下入口复用：Vercel（`api/proxy.ts`）、Cloudflare（`functions/proxy.ts`）、Netlify（`netlify/functions/proxy.ts`）、本地开发（Vite 中间件 `src/middleware/`）、Docker（`proxy-server.js` + nginx `/proxy` 反代 localhost:3001）。新环境 MUST 复用该核心，不得另写代理实现。

已知偏差（待修复）：Cloudflare 入口 `functions/proxy.ts` 当前未导入 proxy-core，而是内联了一份 TS 化副本（Workers 环境读取 `env` 绑定而非 `process.env`）。该偏差不改变本规范的统一要求；收敛方式为让 proxy-core 支持注入 env 取值，再由 Cloudflare 入口改回薄入口，禁止长期保留双份实现。

#### Scenario: 新增部署环境

- **WHEN** 新增部署目标需要代理
- **THEN** 只写薄入口，请求处理全部走 proxy-core

### Requirement: 接口契约

代理端点 SHALL 仅支持 GET 与 OPTIONS 预检（CORS `*`），必填 `url` 查询参数（encodeURIComponent 后的目标地址），缺失返回 400。

#### Scenario: 缺 url 参数

- **WHEN** GET /proxy 无 url 参数
- **THEN** 400，`{ "error": "URL parameter is required" }`

### Requirement: 超时钳制

代理超时 SHALL 由 `PROXY_TIMEOUT_MS` 控制，解析失败回退默认 15000ms，并钳制在 [1000, 120000] 区间。

#### Scenario: 配置越界

- **WHEN** PROXY_TIMEOUT_MS=999999
- **THEN** 实际超时取 120000ms

### Requirement: 错误透传与缓存

代理失败 SHALL 经 `parseProxyError` 提取 message 与底层 cause 透传；成功响应 SHALL 透传上游 Content-Type 与状态码，并设 `Cache-Control: public, max-age=60`。

#### Scenario: 上游 500

- **WHEN** 目标地址返回 500
- **THEN** 代理透传 500 状态码与响应体

### Requirement: Docker 入口的服务端持久化路由

Docker 入口（`proxy-server.js` + nginx）SHALL 额外挂载服务端持久化 API（`/api/auth/*`、`/api/sync`、`/api/storage-status`），实现来自 `@ouonnki/persistence-core` 平台 Adapter，与视频代理端点相互独立。持久化路由 MUST 不设 CORS 通配（与前端同源、凭 Cookie 认证）。未配置 `ADMIN_PASSWORD_HASH` 与 `SESSION_SECRET` 时 MUST 保持本地模式。Vercel、Cloudflare Pages 和 Netlify 除这两项外还需配置成对的 Upstash Redis 凭据。

#### Scenario: 未配置持久化变量的 Docker 部署

- **WHEN** 容器未设置 `ADMIN_PASSWORD_HASH` / `SESSION_SECRET` 且浏览器请求 `GET /api/storage-status`
- **THEN** 响应 `configured: false`，其余持久化接口返回 `STORAGE_NOT_CONFIGURED`，视频代理行为不变

#### Scenario: nginx 持久化路由转发

- **WHEN** 浏览器请求 `/api/` 任意持久化接口
- **THEN** nginx 转发至 localhost:3001（与 `/proxy` 相同的反代目标），携带 X-Forwarded-For/Proto 头
