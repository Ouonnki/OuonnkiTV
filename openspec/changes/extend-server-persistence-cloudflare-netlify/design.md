## Context

Vercel 已通过 Upstash REST 接入持久化。Cloudflare Pages 与 Netlify 已有独立的 `/proxy`，前端使用同源的 `/api` 路由。核心包主入口还导出文件存储与 Express 适配器。

## Goals / Non-Goals

- 两平台复用同一 Web 请求处理流程、认证、状态格式和 Redis 限流，部署时按需开启。
- 保持 Docker、Vercel 和客户端协议兼容。此次不引入 D1 或其他存储驱动。

## Decisions

- 使用只依赖 Web API 的共享模块，直接引用核心内部的认证、服务与 Redis 实现，避开主入口的 Node 依赖。函数编译时打包 TypeScript，省去独立构建产物。
- Pages 用文件路由读取请求和绑定，Netlify 用函数配置声明五个路径。使用各平台提供的客户端 IP，避免信任客户端填写的转发链。
- 四个运行时变量齐全才启用，使用独立的 Redis 实例可隔离不同站点。三个 Serverless 入口共用同一个配置函数，只有两项 Upstash 标准变量均为空时才读取 Vercel 的 KV 别名。沿用 Lua 原子更新，避免函数并发时覆盖他人写入。
- 持久化响应禁用缓存，约束 JSON 大小，存储与未知错误只返回固定说明。

## Risks / Trade-offs

- 平台路由与本机测试环境不同。用平台本地工具验证入口、环境和 Cookie。
- 多站点误用同一数据库会共享状态与限流。部署文档提醒隔离环境，回滚时移除凭据再部署。
