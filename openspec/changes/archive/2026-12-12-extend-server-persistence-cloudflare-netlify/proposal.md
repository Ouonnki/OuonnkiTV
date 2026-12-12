## Why

Cloudflare Pages 和 Netlify 部署只有代理入口，无法启用已有的跨设备同步。按持久化路线图接入两个平台，让管理员沿用同一套 Upstash 配置和客户端。

## What Changes

- 在两平台提供存储状态、登录、会话、退出和同步接口，保留现有代理与静态资源路由。
- 复用 Upstash 原子写入和跨实例登录限流。缺少配置时保持本地模式，故障时隐藏上游细节。
- 增加平台测试与部署说明。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `server-persistence` 扩展到 Cloudflare Pages Functions 和 Netlify Functions。

## Impact

涉及 `packages/persistence-core`、两平台函数入口和部署文档。沿用现有 API、存储键和会话格式，无需迁移数据。
