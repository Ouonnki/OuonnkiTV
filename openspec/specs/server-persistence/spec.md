# 服务端持久化 Specification

## Purpose

为 Docker、Vercel、Cloudflare Pages 和 Netlify 提供可选的跨设备同步。管理员可以创建家庭成员，按用户隔离收藏、观看进度、搜索历史及设置，独立控制成员可用的视频源。未配置服务端存储时保留本地模式。

## Requirements
### Requirement: 存储状态检测与本地模式

系统 SHALL 提供 `GET /api/storage-status` 接口，返回 `{ mode, configured, available, driver }`，且不返回任何服务端秘密变量。未配置持久化环境变量时 `configured` MUST 为 `false`，客户端 MUST 保持纯本地模式，所有现有行为不变。

#### Scenario: 未配置持久化的部署
- **WHEN** 部署未设置 `ADMIN_PASSWORD_HASH`
- **THEN** `/api/storage-status` 返回 `configured: false`，前端不展示登录入口，收藏、历史和搜索历史仅在本地存储

#### Scenario: 已配置持久化的部署
- **WHEN** 部署设置了 `ADMIN_PASSWORD_HASH` 与 `SESSION_SECRET` 且数据卷可写
- **THEN** `/api/storage-status` 返回 `configured: true`、`available: true` 与存储驱动标识

#### Scenario: 存储不可用
- **WHEN** 数据卷不可写或存储健康检查失败
- **THEN** `/api/storage-status` 返回 `available: false` 且包含用户可读原因，客户端进入本地模式

### Requirement: 管理员登录与限流

系统 SHALL 提供 `POST /api/auth/login`，对提交密码与服务端 `ADMIN_PASSWORD_HASH` 做常量时间比较校验；成功时 MUST 颁发含过期时间的签名 Session 并以 `HttpOnly`、`SameSite=Lax`、`Path=/` 的 Cookie 下发（HTTPS 部署时 MUST 附加 `Secure`）；失败 MUST 返回 `INVALID_CREDENTIALS`。登录接口 MUST 实现基本限流，连续失败后临时拒绝请求。

#### Scenario: 正确密码登录
- **WHEN** 未登录用户省略账号或填写 `admin` 并提交正确的管理员密码
- **THEN** 响应包含 `{ user: { id: "admin", role: "admin" } }`，Set-Cookie 携带 HttpOnly Session

#### Scenario: 错误密码登录
- **WHEN** 用户提交错误密码
- **THEN** 响应返回错误码 `INVALID_CREDENTIALS`，不下发 Cookie

#### Scenario: 连续失败限流
- **WHEN** 同一来源短时间连续多次登录失败
- **THEN** 后续登录尝试被临时拒绝并返回可重试提示，限流窗口结束后恢复

### Requirement: Session 校验与退出

系统 SHALL 提供 `GET /api/auth/session` 校验 Cookie 中 Session 的签名与过期时间，并提供 `POST /api/auth/logout` 清除 Cookie。Session 过期或签名无效时 MUST 返回未认证状态。修改 `ADMIN_PASSWORD_HASH` 后，既有 Session MUST 失效。

#### Scenario: 有效 Session 启动校验
- **WHEN** 携带有效管理员 Session Cookie 的客户端请求 `/api/auth/session`
- **THEN** 响应返回 `{ authenticated: true, user: { id: "admin", role: "admin" } }`

#### Scenario: 过期 Session
- **WHEN** Session 已过期的客户端请求 `/api/auth/session`
- **THEN** 响应返回 `authenticated: false`

#### Scenario: 退出登录
- **WHEN** 已登录用户调用 `POST /api/auth/logout`
- **THEN** Cookie 被清除，后续受保护接口返回 `AUTH_REQUIRED`

### Requirement: 用户状态拉取

系统 SHALL 提供需认证的 `GET /api/sync`，按当前账号返回版本及可见状态。管理员首次同步时 MUST 返回空状态标记，成员首次同步时 MUST 下发管理员授权的可用源。数据格式不符合当前 Schema 版本时 MUST 返回 `UNSUPPORTED_SCHEMA_VERSION`。

#### Scenario: 登录后拉取
- **WHEN** 已登录客户端请求 `GET /api/sync` 且服务端存在数据
- **THEN** 响应返回当前 `schemaVersion`、`revision` 与完整用户状态

#### Scenario: 管理员首次同步
- **WHEN** 已登录管理员请求 `GET /api/sync` 且服务端无管理员数据
- **THEN** 响应明确标识服务端无数据，客户端据此上传本地初始状态

#### Scenario: 成员首次同步
- **WHEN** 成员携带匹配的账号标识请求 `GET /api/sync` 且服务端尚无个人记录
- **THEN** 返回 `empty: false`、`revision: 0` 和带授权源的初始状态，订阅列表为空

#### Scenario: 未认证拉取
- **WHEN** 无有效 Session 的客户端请求 `GET /api/sync`
- **THEN** 响应返回 `AUTH_REQUIRED`

### Requirement: 用户状态写入与乐观锁

系统 SHALL 提供需认证的 `PUT /api/sync`，以 `If-Match` 头携带的 `revision` 做乐观锁校验：匹配时写入并返回新 `revision` 与 `updatedAt`；不匹配时 MUST 返回 `REVISION_CONFLICT` 及服务端当前 `revision`，且不覆盖服务端数据。写入前 MUST 校验 Schema，请求体超过大小上限（首版 2 MiB）时 MUST 返回 `PAYLOAD_TOO_LARGE` 且不落盘。

#### Scenario: 正常写入
- **WHEN** 客户端携带当前 `revision` 上传有效状态
- **THEN** 响应返回递增后的新 `revision`，数据持久化到数据卷

#### Scenario: revision 冲突
- **WHEN** 另一设备已更新服务端状态后，本设备携带过期 `revision` 上传
- **THEN** 响应返回 `REVISION_CONFLICT` 与服务端 `revision`，服务端数据保持不变

#### Scenario: 请求体超限
- **WHEN** 上传的状态文档超过 2 MiB
- **THEN** 响应返回 `PAYLOAD_TOO_LARGE`，服务端数据不变，客户端提示清理历史或导出备份

#### Scenario: Schema 校验失败
- **WHEN** 上传的状态缺少必填字段或字段类型错误
- **THEN** 响应返回 `INVALID_STATE_SCHEMA`，服务端数据不变

### Requirement: 删除用户状态

系统 SHALL 提供需认证的 `DELETE /api/sync`，删除服务端当前用户全部状态；删除成功后 `GET /api/sync` MUST 返回空状态。

#### Scenario: 删除服务端数据
- **WHEN** 已登录用户调用 `DELETE /api/sync`
- **THEN** 响应返回成功，服务端状态被删除，客户端本地数据保留

### Requirement: 数据持久性与原子性

服务端状态 MUST 持久化在部署平台对应的持久存储中，写入 MUST 原子。Docker：`/data` 数据卷内先写临时文件再重命名，容器重建、更新或重启后数据保留。Vercel：Upstash Redis 单 key 存储，revision 比较与新值写入 MUST 在同一原子操作（Lua EVAL）内完成，函数实例冷启动或并发请求不产生丢更新。持久化数据 MUST 使用带 `schemaVersion` 的版本化格式。服务端检测到状态损坏时 MUST 拒绝覆盖写入并以 STORAGE_UNAVAILABLE 提示。

#### Scenario: 容器重建后数据保留
- **WHEN** 使用同一数据卷销毁并重建容器
- **THEN** 登录同一管理员后，收藏、历史和搜索历史与重建前一致

#### Scenario: 写入中断
- **WHEN** Docker 写入过程中进程中断
- **THEN** 数据卷中的状态文件要么是写入前的完整内容，要么是写入后的完整内容，不出现半写状态

#### Scenario: Vercel 并发写入不丢更新
- **WHEN** 两个设备同时基于同一 revision 提交写入
- **THEN** 仅一个请求成功，另一个返回 REVISION_CONFLICT 与服务端最新 revision，不出现双写覆盖

#### Scenario: 函数实例重建后数据保留
- **WHEN** Vercel 函数实例冷启动或重新部署
- **THEN** Upstash Redis 中的状态数据保留，登录同一管理员后同步继续

### Requirement: 本地优先同步

客户端 MUST 先将收藏、观看历史/播放进度、搜索历史、设置、视频源与订阅的修改写入本地存储并立即生效，再异步同步服务端。同步失败 MUST NOT 回滚本地修改；同步 MUST 采用防抖合并与指数退避重试，并展示待同步状态、最后同步时间与错误摘要。

#### Scenario: 离线收藏
- **WHEN** 服务端不可达时用户收藏一个视频
- **THEN** 收藏立即在本地生效，修改进入待同步队列，界面显示待同步状态

#### Scenario: 网络恢复重试
- **WHEN** 服务端恢复可达
- **THEN** 队列中的待同步修改按指数退避策略上传成功，待同步计数清零

### Requirement: 启动合并

登录成功后客户端 MUST 拉取服务端状态：服务端为空时上传本地初始状态；双方都有数据时，收藏与观看历史按稳定标识以较新更新时间胜出合并，搜索历史去重并按时间排序，设置按版本计数整体胜出，视频源与订阅按 id 并集、冲突条目按各自版本计数胜出；合并结果 MUST 同时更新本地与服务端。

#### Scenario: 首次同步上传
- **WHEN** 已登录且服务端无数据
- **THEN** 本地收藏、历史和搜索历史被上传为服务端初始状态

#### Scenario: 新设备恢复
- **WHEN** 本地无数据的新设备登录已有服务端数据的账号
- **THEN** 服务端状态完整下载并更新本地

#### Scenario: 双端数据合并
- **WHEN** 两台设备各自产生收藏后先后同步
- **THEN** 合并后两端收藏并集保留，较新的进度与记录胜出

#### Scenario: 设置冲突
- **WHEN** 两台设备离线各自修改设置后同步
- **THEN** `settingsVersion` 计数较高一侧的设置整体胜出，两端收敛一致

#### Scenario: 视频源/订阅并集合并
- **WHEN** 两台设备各自添加不同视频源或订阅后同步
- **THEN** 合并后两端条目按 id 并集保留，同 id 冲突取版本计数高者

### Requirement: 删除墓碑

客户端删除收藏、观看历史、搜索历史、视频源或订阅时 MUST 立即记录墓碑（`<scope>:<key>` + 删除时间），独立持久化，本地模式下也生效。墓碑 MUST 随 UserState 同步，合并取两侧并集；合并后的条目 MUST 按墓碑过滤——条目时间戳晚于删除时间的保留（含删除后重新添加），否则丢弃。墓碑 MUST 有保留期并在上传/合并时剪枝。设置无删除语义，不参与墓碑。

#### Scenario: 跨设备删除收藏
- **WHEN** 设备 A 删除一个收藏后同步，设备 B 随后合并
- **THEN** 该收藏在设备 B 上被墓碑过滤，不再复活

#### Scenario: 删除后重新添加
- **WHEN** 用户删除一个视频源后又重新添加它（条目时间戳晚于删除时间）
- **THEN** 合并时该条目胜出墓碑，在所有设备恢复

#### Scenario: 离线删除
- **WHEN** 未登录同步时用户清空本地收藏
- **THEN** 墓碑已记录并持久化，之后登录同步时删除传播到服务端与其他设备

### Requirement: 回前台拉取合并

已登录且本地无待传变更时，标签页回到前台（`visibilitychange` 变为 visible）客户端 MUST 拉取服务端状态。管理员在 revision 不变时可跳过合并。成员即使个人 revision 未变，也 MUST 重新应用服务端返回的授权源。网络失败时保留本地修改，认证失败按会话过期处理。

#### Scenario: 休眠标签页恢复更新
- **WHEN** 另一台设备上传新收藏后，本设备长期开着的标签页回到前台
- **THEN** 本设备自动拉取并显示新收藏，无需刷新页面

#### Scenario: 本地脏数据时不拉取
- **WHEN** 标签页有未上传的本地修改时回到前台
- **THEN** 不执行拉取，由防抖上传流程先推送本地变更

### Requirement: 故障与认证过期降级

已验证的页面在暂时断网时 MUST 保留本地操作能力。Session 过期时客户端 MUST 暂停上传并保留待同步数据。成员重新打开页面或会话失效后，须联网验证身份才能查看账号数据。

#### Scenario: Session 过期
- **WHEN** 同步时服务端返回 `AUTH_REQUIRED`
- **THEN** 客户端暂停上传，保留待同步队列，提示用户重新登录

#### Scenario: Schema 不兼容
- **WHEN** 服务端返回 `UNSUPPORTED_SCHEMA_VERSION`
- **THEN** 客户端停止覆盖服务端数据，本地功能不受影响，提示升级或导出备份

### Requirement: 秘密与错误响应边界

服务端秘密变量（`ADMIN_PASSWORD_HASH`、`SESSION_SECRET`）MUST NOT 进入客户端构建产物或运行时配置。所有持久化接口的错误响应 MUST 采用统一 `{ code, message, retryable }` 格式，且 MUST NOT 包含秘密变量值、存储内部路径细节或原始服务端堆栈。日志 MUST NOT 记录密码、Cookie、Token 或完整用户状态。

#### Scenario: 统一错误格式
- **WHEN** 任一持久化接口发生错误
- **THEN** 响应为 `{ code, message, retryable }` 结构，不包含 Upstash/文件路径、Session Secret 或堆栈

#### Scenario: 客户端构建产物检查
- **WHEN** 构建后的客户端产物中搜索 `ADMIN_PASSWORD_HASH` 与 `SESSION_SECRET` 的值
- **THEN** 无任何匹配

### Requirement: Vercel Serverless 部署支持

Vercel 部署 SHALL 以 Serverless Function 提供 `/api/storage-status`、`/api/auth/*` 与 `/api/sync` 全部持久化接口，接口协议与 Docker 部署一致。状态存储 SHALL 使用 Upstash Redis（REST API），登录限流 MUST 跨函数实例共享（Redis 计数）。`/api/proxy` 既有代理接口 MUST 不受影响。

#### Scenario: Vercel 已配置持久化
- **WHEN** Vercel 部署设置了 `ADMIN_PASSWORD_HASH`、`SESSION_SECRET` 与 Upstash Redis 环境变量
- **THEN** `/api/storage-status` 返回 `configured: true`、`available: true`、`driver: upstash-redis`，登录后同步行为与 Docker 一致

#### Scenario: Vercel 未配置
- **WHEN** Vercel 部署未设置持久化环境变量
- **THEN** `/api/storage-status` 返回 `configured: false`，前端保持本地模式，`/api/proxy` 与静态资源行为不变

#### Scenario: 限流跨实例生效
- **WHEN** 管理员登录连续失败次数达到上限，且请求落在不同函数实例
- **THEN** 任意实例上的后续登录请求均被限流拒绝，窗口滑出后自动恢复

### Requirement: Cloudflare Pages 与 Netlify 持久化

Cloudflare Pages Functions 和 Netlify Functions SHALL 在同源提供 `/api/storage-status`、`/api/auth/login`、`/api/auth/session`、`/api/auth/logout`、`/api/auth/members` 和 `/api/sync`。两平台 MUST 使用 Upstash Redis 原子更新状态和跨实例登录限流，沿用现有认证与同步协议。响应 MUST 禁止缓存，原有 `/proxy` 和静态资源路由 MUST 保持可用。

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

### Requirement: 成员会话与分区写入

启用持久化后系统 SHALL 兼容原管理员登录，支持成员以账号密码登录。成员同步 MUST 按签名会话中的用户分区。成员请求 `/api/sync` 或 `/api/auth/logout` 时 MUST 在 `X-Oki-User` 中提供用户 ID。旧版管理员客户端可省略该头。声明与会话不符时返回 HTTP 401 和 `SESSION_CHANGED`。

#### Scenario: 切换会话

- **WHEN** 浏览器切换到另一个成员，原会话待传请求晚到
- **THEN** 原请求被拒绝，目标账号数据不变
