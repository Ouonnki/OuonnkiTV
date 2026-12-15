# 服务端持久化路线图

> 状态：已交付（Phase 1–4 均已上线并归档）  
> 最后更新：2026-12-15<br>
> 当前阶段：Vercel、Netlify、Cloudflare Pages 复用 Upstash 存储；Docker 用 `/data` 卷 JSON 文件原子写<br>
> 首发平台：Docker  
> 文档用途：记录已确认决策、阶段计划、接口契约、验收标准和待决事项。实施过程中持续更新，不作为已交付功能说明。

## 1. 背景

OuonnkiTV 的主要方向是提供一个可 Fork、可一键部署、默认低配置成本的视频聚合前端。现有收藏、观看历史、播放进度、设置和视频源主要保存在浏览器本地。清理站点数据或更换浏览器后，用户数据会丢失。

服务端持久化需要满足两个目标：

1. 为有需要的用户提供跨浏览器、跨设备的数据持久化能力。
2. 不提高普通用户的一键部署门槛；未配置服务端存储时，现有本地模式必须完整可用。

## 2. 已确认决策

### 2.1 产品决策

- 默认继续使用本地存储，不强制配置数据库。
- 服务端持久化是可选增强能力。
- 第一阶段只支持 Vercel。
- 第一阶段完成时，核心代码必须为 Netlify、Cloudflare Pages 和 Docker 预留低成本接入能力。
- 第一阶段只实现单管理员，不实现注册、找回密码和成员管理。
- 服务端不可用时，播放、收藏和历史记录仍可在本地工作。

### 2.2 技术决策

- 第一阶段平台运行时使用 Vercel Functions。
- 第一阶段存储使用 Upstash Redis REST。
- 客户端采用 Local-first：先更新 Zustand 和本地存储，再异步同步服务端。
- 平台适配与存储适配分离。
- 核心服务使用标准 `Request`、`Response`、`fetch` 和 Web Crypto API。
- 服务端秘密变量不得使用 `OKI_` 前缀，避免进入 Vite 客户端环境。
- 所有持久化数据使用版本化 Schema。
- 写入使用 `revision` 乐观锁，防止多设备静默覆盖。

## 3. 需求范围

### 3.1 Phase 1 范围

- Vercel 服务端认证。
- 单管理员登录、退出和 Session 校验。
- Upstash Redis REST 存储适配。
- 收藏同步。
- 观看历史和播放进度同步。
- 搜索历史同步。
- 设置同步。
- 视频源和订阅同步。
- 服务端存储状态检测。
- 本地数据完整导入导出。
- 未配置或不可用时自动降级到本地模式。
- 多设备写入冲突检测。

### 3.2 非目标

- 用户注册。
- 邮箱验证和找回密码。
- 家庭成员管理。
- 角色权限后台。
- 实时 WebSocket 推送。
- 服务端媒体代理缓存。
- Netlify、Cloudflare Pages、Docker 的正式适配。
- Supabase、PostgreSQL、D1、SQLite 的正式实现。

## 4. 影响范围

### 4.1 会变化的流程

- 登录从前端密码比较调整为服务端校验。
- 应用启动后增加 Session 检查和服务端状态拉取。
- 收藏、历史、设置和视频源修改后增加后台同步。
- 设置页增加存储状态、最后同步时间、待同步状态和错误提示。
- 完整配置导入导出增加用户数据。

### 4.2 不变化的流程

- 未配置服务端存储时，应用继续使用现有本地存储。
- 搜索、详情、播放和视频源代理不依赖持久化服务。
- 服务端临时不可用时，不阻塞用户操作。
- 现有部署按钮和基础 Vercel 部署流程继续可用。

## 5. 架构设计

### 5.1 分层

```text
客户端状态层
  Zustand / localStorage

同步客户端
  拉取、排队、防抖、重试、冲突处理

平台 HTTP Adapter
  Vercel / Netlify / Cloudflare Pages / Docker

持久化核心
  认证、校验、同步服务、Schema 迁移

存储 Adapter
  Upstash / D1 / SQLite / Redis / PostgreSQL
```

平台 Adapter 与存储 Adapter 必须独立。新增部署平台时不得修改同步业务逻辑；新增数据库时不得修改平台入口。

### 5.2 建议目录

```text
packages/
  persistence-core/
    package.json
    src/
      auth/
        password.ts
        session.ts
      domain/
        user-state.ts
        sync-result.ts
      http/
        auth-handler.ts
        sync-handler.ts
        storage-status-handler.ts
      schemas/
        user-state.schema.ts
      services/
        sync-service.ts
      storage/
        storage-adapter.ts
        upstash-adapter.ts
      index.ts

api/
  auth/
    login.ts
    logout.ts
    session.ts
  sync.ts
  storage-status.ts

src/shared/sync/
  sync-client.ts
  sync-store.ts
  sync-queue.ts
  merge.ts
  types.ts
```

### 5.3 核心边界

核心 Handler 统一使用 Web 标准接口：

```ts
export interface PersistenceContext {
  storage: StorageAdapter | null
  sessionSecret: string | null
  adminPasswordHash: string | null
}

export async function handleSyncRequest(
  request: Request,
  context: PersistenceContext,
): Promise<Response>
```

核心层禁止直接依赖：

- `VercelRequest`、`VercelResponse`
- Netlify Event 类型
- Cloudflare Pages 专用上下文
- Express Request/Response
- Node.js `fs`
- TCP Redis Driver
- 平台专属环境变量读取逻辑

## 6. 数据模型

### 6.1 用户状态

```ts
export interface UserState {
  schemaVersion: 1
  revision: number
  updatedAt: string

  favorites: FavoriteItem[]
  viewingHistory: ViewingHistoryItem[]
  searchHistory: string[]

  settings: SettingsConfig
  videoSources: VideoSourceConfig[]
  subscriptions: SubscriptionConfig[]
}
```

第一阶段用户固定为 `admin`，但存储接口和 Key 必须保留 `userId`：

```text
ouonnkitv:v1:user:admin:state
```

### 6.2 存储接口

```ts
export interface StoredUserState {
  userId: string
  revision: number
  state: UserState
  updatedAt: string
}

export interface StorageAdapter {
  getUserState(userId: string): Promise<StoredUserState | null>

  compareAndSetUserState(input: {
    userId: string
    expectedRevision: number
    state: UserState
  }): Promise<
    | { ok: true; revision: number; updatedAt: string }
    | { ok: false; reason: 'revision_conflict'; serverRevision: number }
  >

  deleteUserState(userId: string): Promise<void>

  healthCheck(): Promise<{
    available: boolean
    driver: string
    message?: string
  }>
}
```

Upstash Adapter 需要使用原子比较更新，不能先读 revision 再无条件写入。

## 7. 接口契约

### 7.1 新接口

| 接口 | 请求 | 响应 | 说明 |
|---|---|---|---|
| `POST /api/auth/login` | `{ password: string }` | `{ user: { id, role } }`，并写入 HttpOnly Cookie | 服务端校验管理员密码 |
| `POST /api/auth/logout` | 无 | `{ success: true }`，并清除 Cookie | 注销当前 Session |
| `GET /api/auth/session` | Cookie | `{ authenticated, user? }` | 应用启动时校验 Session |
| `GET /api/sync` | Cookie | `{ schemaVersion, revision, state }` | 拉取当前用户服务端状态 |
| `PUT /api/sync` | Header `If-Match`；Body `UserState` | `{ revision, updatedAt }` | 使用 revision 乐观锁保存 |
| `DELETE /api/sync` | Cookie；二次确认信息待定 | `{ success: true }` | 删除当前用户服务端数据 |
| `GET /api/storage-status` | Cookie 可选 | `{ mode, configured, available, driver }` | 设置页显示存储状态，不返回秘密变量 |

### 7.2 错误码

```text
AUTH_REQUIRED
INVALID_CREDENTIALS
STORAGE_NOT_CONFIGURED
STORAGE_UNAVAILABLE
INVALID_STATE_SCHEMA
UNSUPPORTED_SCHEMA_VERSION
REVISION_CONFLICT
PAYLOAD_TOO_LARGE
INTERNAL_ERROR
```

错误响应统一：

```ts
interface ApiError {
  code: string
  message: string
  retryable: boolean
}
```

不得向客户端返回 Upstash URL、Token、Session Secret 或原始服务端错误堆栈。

## 8. 状态机与交互

```mermaid
flowchart TD
  A[应用启动] --> B[恢复本地 Zustand 状态]
  B --> C[GET /api/storage-status]
  C --> D{服务端存储可用?}
  D -- 否 --> E[保持本地模式]
  D -- 是 --> F[GET /api/auth/session]
  F --> G{已登录?}
  G -- 否 --> H[等待用户登录]
  G -- 是 --> I[GET /api/sync]
  I --> J{存在服务端状态?}
  J -- 否 --> K[上传本地初始状态]
  J -- 是 --> L[比较 revision 和 updatedAt]
  L --> M{存在冲突?}
  M -- 否 --> N[合并并更新本地状态]
  M -- 是 --> O[执行自动合并或提示用户]
  K --> P[进入已同步状态]
  N --> P
  O --> P
  E --> Q[本地功能正常可用]
```

用户操作始终先写本地。后台同步失败时进入“待同步”状态，不回滚用户刚完成的收藏、播放进度或设置修改。

## 9. 同步策略

### 9.1 写入

- 本地修改立即生效。
- 修改进入同步队列。
- 默认防抖时间建议为 `800 ms`。
- 同类连续修改合并为一次上传。
- 上传携带当前 `revision`。
- 成功后保存服务端返回的新 `revision`。
- 网络失败采用指数退避，且设置最大重试间隔。

### 9.2 合并

- 收藏按稳定 ID 合并，较新的 `updatedAt` 胜出。
- 观看历史按影片、来源和剧集标识合并，较新的记录胜出。
- 播放进度使用更新时间较新的记录。
- 搜索历史去重后按时间排序，并受最大条数限制。
- 设置、视频源和订阅第一阶段采用整组覆盖；检测到双方同时修改时提示用户选择。
- 删除操作需要 Tombstone 或等价机制，避免已删除数据被旧设备重新上传。

### 9.3 数据限制

- 服务端必须限制请求体大小。
- 收藏、历史和搜索历史继续遵循客户端最大条数配置。
- 第一阶段暂定最大状态文档为 `2 MiB`，实施前确认 Upstash 成本与请求限制。

## 10. 认证与安全

### 10.1 环境变量

```env
ADMIN_PASSWORD_HASH=...
SESSION_SECRET=...
UPSTASH_REDIS_REST_URL=...
UPSTASH_REDIS_REST_TOKEN=...
```

上述变量均为服务端秘密，不得使用 `OKI_` 前缀。

### 10.2 Session

- 使用服务端签名 Session。
- Cookie 必须设置 `HttpOnly`、`Secure`、`SameSite=Lax` 和 `Path=/`。
- Session 必须包含过期时间。
- 密码变化后应支持让旧 Session 失效。
- 登录接口需要基本限流。
- 日志不得记录密码、Cookie、Token 和完整用户状态。

### 10.3 兼容说明

现有 `OKI_ACCESS_PASSWORD` 属于客户端公开配置，不能作为持久化 API 的安全边界。Phase 1 需要保留迁移提示，但服务端持久化启用时必须使用新的服务端认证。

## 11. 异常与降级

| 场景 | 用户行为 | 系统处理 |
|---|---|---|
| 未配置 Upstash | 正常使用应用 | 使用本地模式；设置页提示可选开启云同步 |
| Upstash 暂时不可用 | 正常收藏、播放和修改设置 | 保留本地修改并进入待同步状态 |
| Session 过期 | 本地功能继续可用 | 暂停上传并提示重新登录 |
| Schema 不兼容 | 本地功能继续可用 | 停止覆盖服务端数据并提示升级或导出备份 |
| revision 冲突 | 本地功能继续可用 | 拉取服务端状态，自动合并或提示选择 |
| 数据超限 | 本地功能继续可用 | 拒绝上传并提示清理历史或导出备份 |
| 服务端状态损坏 | 不自动覆盖本地数据 | 保留本地副本，提示导出诊断信息 |

## 12. 涉及文件

| 文件或目录 | 类型 | 职责 |
|---|---|---|
| `packages/persistence-core/` | 新增 | 平台无关持久化核心、Storage Adapter、认证和接口 Handler |
| `api/auth/*.ts` | 新增 | Vercel 认证入口 |
| `api/sync.ts` | 新增 | Vercel 同步入口 |
| `api/storage-status.ts` | 新增 | Vercel 存储状态入口 |
| `src/shared/sync/` | 新增 | 客户端同步、队列、重试和合并逻辑 |
| `src/shared/store/authStore.ts` | 修改 | 从客户端密码比较迁移到服务端 Session |
| `src/shared/store/viewingHistoryStore.ts` | 修改 | 产生可同步变更和稳定更新时间 |
| `src/features/favorites/store/favoritesStore.ts` | 修改 | 产生可同步变更、删除 Tombstone 和更新时间 |
| `src/shared/store/settingStore.ts` | 修改 | 接入设置同步 |
| `src/shared/store/apiStore.ts` | 修改 | 接入视频源同步 |
| `src/shared/store/subscriptionStore.ts` | 修改 | 接入订阅同步 |
| `src/shared/hooks/usePersonalConfig.ts` | 修改 | 完整导入导出收藏、历史和搜索历史 |
| `vercel.json` | 可能修改 | API 路由与 SPA Rewrite 兼容 |
| `docs/deployment.md` | 修改 | Vercel Upstash 配置指南和降级说明 |
| `docs/configuration.md` | 修改 | 服务端环境变量和安全提示 |

文件清单属于候选设计。实施前需要通过代码结构检查确认最终路径，新增文件不得复制已有业务逻辑。

## 13. 可观测性

第一阶段只记录必要运行信息：

- 存储 Driver。
- 存储健康检查结果。
- 同步成功和失败计数。
- 冲突计数。
- 同步耗时。
- 请求体大小。
- Schema 迁移失败。

日志不得包含：

- 收藏内容。
- 观看历史。
- 视频源地址。
- 密码和 Session。
- Upstash 凭据。

前端设置页建议显示：

- 当前模式：本地或云同步。
- 服务端连接状态。
- 最后成功同步时间。
- 待同步修改数量。
- 最近错误的用户可读摘要。
- 导出完整备份入口。

## 14. 测试计划

### 14.1 单元测试

- UserState Schema 校验。
- Schema 版本迁移。
- 收藏、历史和搜索历史合并。
- 删除 Tombstone 行为。
- revision 冲突。
- Session 签名、过期和篡改。
- Upstash Adapter 成功、失败和超时。

### 14.2 集成测试

- 登录后首次上传本地数据。
- 新设备登录后恢复数据。
- 服务端不可用时本地继续工作。
- 恢复网络后重试成功。
- 两个客户端同时修改产生冲突。
- Session 过期后暂停上传。
- 未配置 Upstash 时自动使用本地模式。

### 14.3 回归测试

- 未开启服务端持久化时，现有搜索、收藏、历史和播放流程不变。
- 配置导入导出兼容旧版本文件。
- Vercel SPA Rewrite 不吞掉 `/api/*`。
- 不向客户端构建产物注入服务端秘密。

## 15. Phase 1 里程碑

### M1：契约与核心骨架

- [x] 确认 UserState 字段和大小限制。
- [x] 创建 `persistence-core` 包。
- [x] 定义 Storage Adapter。
- [x] 定义 API 错误码。
- [ ] 增加 Schema 和迁移测试。（Schema 校验与拒绝测试已有；跨版本迁移代码未实现，仓库仅 schemaVersion 1，旧版本直接返回 UNSUPPORTED_SCHEMA_VERSION）

### M2：Vercel 认证

- [x] 定义密码 Hash 生成方式。（`scripts/generate-admin-hash.mjs`）
- [x] 实现登录接口。
- [x] 实现退出接口。
- [x] 实现 Session 校验接口。
- [x] 增加登录限流。
- [x] 更新 Auth Store。

### M3：Upstash 持久化

- [x] 实现 Upstash Adapter。
- [x] 实现原子 revision 更新。（Lua EVAL 原子 CAS）
- [x] 实现存储健康检查。
- [x] 实现 `GET /api/sync`。
- [x] 实现 `PUT /api/sync`。
- [x] 实现 `DELETE /api/sync`。

### M4：客户端 Local-first 同步

- [x] 建立同步队列。
- [x] 实现防抖上传。
- [x] 实现指数退避。
- [x] 实现启动拉取。
- [x] 实现自动合并。
- [x] 实现冲突提示。
- [x] 实现待同步和最后同步状态。

### M5：完整备份与设置页

- [x] 导出收藏。
- [x] 导出观看历史和播放进度。
- [x] 导出搜索历史。
- [x] 支持合并导入和覆盖导入。
- [x] 增加存储状态面板。
- [x] 增加完整备份提示。

### M6：交付与验证

- [x] 更新 Vercel 部署文档。
- [x] 更新环境变量文档。
- [x] 增加关键集成测试。（`scripts/persistence-platforms.test.ts`、`e2e/settings-data-sync.spec.ts`）
- [ ] CI 在 PR 中运行 `pnpm test` 和 `pnpm build`。（当前四个 workflow 均无 pull_request 触发）
- [x] 验证未配置 Upstash 的部署。（e2e 与 Docker 层面验证；未做线上无 Upstash 的独立部署冒烟）
- [x] 验证已连接 Upstash 的部署。（Vercel 线上冒烟，见归档 change 任务 9.2/9.3）
- [x] 检查客户端构建产物不含秘密变量。

## 16. 平台接入进度

### Phase 2：Netlify

- `netlify/functions/persistence.ts` 声明六条同源 API 路由（storage-status、auth/login、auth/logout、auth/session、auth/members、sync），从函数环境读取配置，通过 `context.ip` 获取限流来源。
- 与 Pages 共用 `packages/persistence-core/src/platform/web.ts`。平台入口回归测试位于 `scripts/persistence-platforms.test.ts`。

### Phase 3：Cloudflare Pages

- `functions/api/[[path]].ts` 从 `context.env` 读取绑定，用 `CF-Connecting-IP` 限流。认证使用 Web Crypto，函数不引入 Express 或 Node 文件系统。
- 两平台与 Vercel 均通过 Upstash REST 持久化并共享相同的原子更新协议，见[部署指南](../deployment.md#serverless-持久化配置)。
- 后续可增加 D1 Storage Adapter，作为平台原生选项。

### Phase 4：Docker（提前为首发生效，2026-12-10 实施）

- ~~先复用 Upstash Adapter~~：改为 JSON 文件原子写（决策记录 2026-12-10）。
- ~~增加 SQLite Storage Adapter~~：首版不实现；StorageAdapter 接口保留，后续按需。
- 默认挂载 `/data` 命名卷（`ouonnkitv-data:/data`）。
- 服务端持久化模式：配置 `ADMIN_PASSWORD_HASH` + `SESSION_SECRET` 两个环境变量即启用，未配置保持本地模式。
- 已验证：容器更新、重建数据保留、备份恢复（拷卷）、revision 乐观锁冲突。

## 17. 待决事项

| 问题 | 建议 | 影响 |
|---|---|---|
| Phase 1 是否同步全部设置和视频源 | 建议同步，但允许用户关闭视频源同步 | 影响 UserState 和冲突策略 |
| 管理员密码 Hash 如何生成 | 提供 CLI 或文档命令，禁止部署者手写明文 Hash | 影响一键部署体验 |
| Session 有效期 | 建议默认 7 天，可由服务端变量配置 | 影响安全和使用体验 |
| 服务端初始为空时是否自动上传本地数据 | 建议登录后明确确认一次 | 防止错误浏览器覆盖服务端 |
| 双方都有数据时默认合并还是询问 | 收藏和历史自动合并；设置和源询问 | 影响启动交互 |
| Upstash 文档大小和成本上限 | 实施前验证，暂定 `2 MiB` | 影响是否需要拆分 Key |
| 删除传播方式 | 建议 Tombstone，并定期压缩 | 防止旧设备恢复已删数据 |
| 是否保留旧 `OKI_ACCESS_PASSWORD` | 未启用服务端持久化时保留；启用后提示迁移 | 影响向后兼容 |

## 18. 决策记录

| 日期 | 决策 | 原因 |
|---|---|---|
| 2026-08-28 | 默认继续使用本地存储 | 保持一键部署和低使用门槛 |
| 2026-08-28 | 服务端持久化作为可选增强 | 避免数据库成为基础功能前置条件 |
| 2026-08-28 | 第一阶段只支持 Vercel | 缩小首发范围，先验证产品价值 |
| 2026-08-28 | 第一阶段使用 Upstash Redis REST | 适配 Vercel，且后续平台可继续复用 |
| 2026-08-28 | 平台 Adapter 与存储 Adapter 分离 | 降低 Netlify、Cloudflare Pages 和 Docker 接入成本 |
| 2026-08-28 | 客户端使用 Local-first 同步 | 服务端故障不得影响核心播放体验 |
| 2026-12-10 | 首发平台由 Vercel 调整为 Docker（原 Phase 4 提前） | 自托管用户占多数，`/data` 卷 + JSON 文件原子写可零外部依赖落地；persistence-core 架构不变，Vercel/Upstash 后续按原 Phase 1 接入 |
| 2026-12-10 | Docker 首版存储用 JSON 文件原子写（替代原 SQLite 计划） | 单管理员、≤2 MiB 文档、防抖写入的量级下 SQLite 无收益，且避免原生编译依赖破坏镜像可复现构建；StorageAdapter 接口不变 |
| 2026-12-10 | 首版同步范围为核心数据（收藏/历史/搜索历史） | 缩小冲突合并切片；设置、视频源、订阅留下一批 |
| 2026-12-10 | 同步范围同日扩展为全量（设置/视频源/订阅随核心数据同步） | 用户确认全量覆盖；设置/订阅按 store 版本计数整体决胜，源/订阅条目按 id 并集，schemaVersion 保持 1（新字段 optional 向前兼容） |
| 2026-12-10 | 增加 visibilitychange 回前台拉取合并 | 事件驱动上传只读端收不到更新；回前台且本地干净时静默 GET 合并，无需长连接 |
| 2026-12-10 | 首版无删除 Tombstone | 单管理员场景 updatedAt 胜出已够用；Tombstone 列入下一批（见 9.2） |
| 2026-12-10 | 同日落地删除 Tombstone（`<scope>:<key>` 墓碑，TTL 30 天，同日取代上一条） | 跨设备删除不复活需要"删除事实"随状态传播；墓碑在删除动作时本地记录（离线也生效）、合并时按条目时间戳过滤（新者胜墓碑）、30 天 TTL 剪枝防无限增长；设置整体决胜不参与墓碑；schemaVersion 保持 1（`tombstones` optional 向前兼容） |

## 19. 文档维护规则

- 范围变化时先更新“已确认决策”和“非目标”。
- 开始实施前，将对应里程碑状态改为进行中。
- 完成任务后勾选对应清单，不删除历史决策。
- 决策变化时在“决策记录”增加新行，并注明替代关系。
- 接口或数据模型变化时同步更新 Schema、接口契约和测试计划。
- 每次 Phase 发布后更新当前阶段、最后更新时间和剩余风险。
