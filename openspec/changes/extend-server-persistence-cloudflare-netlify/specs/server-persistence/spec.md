## ADDED Requirements

### Requirement: Cloudflare Pages 与 Netlify 持久化

Cloudflare Pages Functions 和 Netlify Functions SHALL 在同源提供 `/api/storage-status`、`/api/auth/login`、`/api/auth/session`、`/api/auth/logout` 和 `/api/sync`。两平台 MUST 使用 Upstash Redis 原子更新状态和跨实例登录限流，沿用现有认证与同步协议。响应 MUST 禁止缓存，原有 `/proxy` 和静态资源路由 MUST 保持可用。

#### Scenario: 配置不完整
- **WHEN** 任一平台缺少管理员哈希、会话密钥、Redis REST 地址或令牌
- **THEN** 状态接口返回本地模式且 configured 和 available 均为 false，不发起 Redis 请求

#### Scenario: Redis 变量来自不同组
- **WHEN** 只提供 Upstash 标准地址与 KV 别名令牌，或反过来
- **THEN** 持久化保持未配置状态，不向其他组提供的地址发送令牌

#### Scenario: 登录和跨实例同步
- **WHEN** 配置完整且存储可用，管理员通过 HTTPS 登录并使用返回的 Cookie 同步
- **THEN** 状态接口返回 upstash-redis，Cookie 带 Secure 与 HttpOnly，另一实例可读取写入的状态，旧 revision 写入返回 409，删除后读到空状态，退出清除 Cookie

#### Scenario: 跨实例登录限流
- **WHEN** 同一客户端 IP 在窗口内连续输错密码达到上限
- **THEN** 后续登录即使落到不同实例也返回 429，不因更换客户端转发头而绕过

#### Scenario: 存储异常
- **WHEN** Redis 不可用或返回含内部细节的错误
- **THEN** 状态接口返回 available 为 false，依赖存储的操作返回可重试的存储错误，响应中没有上游错误详情和凭据
