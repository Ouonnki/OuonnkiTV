# Proposal

## Why

OuonnkiTV 的收藏、观看历史、播放进度和搜索历史全部保存在浏览器 localStorage 中，清理站点数据或更换浏览器/设备后用户数据会丢失。服务端持久化是既定路线图（`docs/roadmap/server-persistence.md`），用户已确认按部署方式逐个落地，Docker 作为首个目标平台：自托管用户占多数，且 `/data` 卷 + 本地文件存储可以做到零外部依赖。

## What Changes

- 新增 `packages/persistence-core`：平台无关的持久化核心（Schema 校验、管理员认证、Session、同步 Handler、StorageAdapter 接口），核心代码不依赖 Express/Vercel/Netlify 专有类型。
- Docker 平台接入：`proxy-server.js` 挂载 `/api/auth/*`、`/api/sync`、`/api/storage-status` 路由；`nginx.conf` 新增 `location /api/` 转发；Docker 镜像打包 persistence-core 构建产物。
- 新增 JSON 文件存储 Adapter：原子写（临时文件 + rename）落 `/data` 卷，无新增运行时依赖；容器重建后数据保留。
- 新增客户端同步层 `src/shared/sync/`：local-first（本地先生效）、防抖队列、指数退避重试、`revision` 乐观锁冲突检测、启动时拉取合并。
- 管理员认证：`ADMIN_PASSWORD_HASH` + `SESSION_SECRET` 服务端环境变量（无 `OKI_` 前缀，不进客户端构建产物），HttpOnly Cookie Session；登录限流。
- `authStore` 增加服务端 Session 模式：未配置持久化时保持现有客户端 `OKI_ACCESS_PASSWORD` 行为不变。
- 首版同步范围（核心数据）：收藏、观看历史/播放进度、搜索历史。设置、视频源、订阅不在本批。
- 设置页新增存储状态信息（登录状态、同步状态、最后同步时间）。
- 文档：`docs/deployment.md`（Docker `/data` 卷配置）、`docs/configuration.md`（新环境变量与 hash 生成命令）、roadmap 决策记录更新（首发平台由 Vercel 调整为 Docker）。

## Capabilities

### New Capabilities

- `server-persistence`: 服务端持久化能力——Docker 部署下的管理员认证与 Session、用户状态存储与同步接口、客户端 local-first 同步行为、未配置/不可用时的降级，以及存储边界（数据卷、原子写、大小限制）。

### Modified Capabilities

（无——现有 5 个 spec 的需求均不因本变更改变。）

## Impact

- 新增：`packages/persistence-core/`、`src/shared/sync/`、Docker `/api` 路由与 nginx location。
- 修改：`proxy-server.js`、`nginx.conf`、`Dockerfile`（打包新产物）、`docker-compose.yml`（`/data` 卷 + 服务端环境变量）、`src/shared/store/authStore.ts`（增加服务端 Session 分支）、`src/features/favorites/store/favoritesStore.ts`、`src/shared/store/viewingHistoryStore.ts`、`src/shared/store/searchStore.ts`（产生可同步变更信号）、设置页 UI。
- 依赖：无新增 npm 运行时依赖（JSON 文件存储、`node:crypto`/Web Crypto）。
- 兼容性：未配置 `ADMIN_PASSWORD_HASH` 时所有现有行为不变；`OKI_ACCESS_PASSWORD` 客户端访问密码继续独立生效。
