# Design

## Context

现状：客户端所有用户数据（收藏/观看历史/进度/搜索历史）在 zustand persist + localStorage；Docker 运行时 = nginx 静态 + Express `proxy-server.js`(:3001，仅 `/proxy` 路由)，镜像运行时依赖经 `docker/proxy/package-lock.json` 固定（express 4.22.3）；`authStore` 用公开配置 `OKI_ACCESS_PASSWORD` 做前端比较，属客户端访问控制而非安全边界。

约束（来自 `docs/roadmap/server-persistence.md` 与本变更决策）：平台 Adapter 与存储 Adapter 分离；核心 Handler 用平台无关接口；服务端秘密变量不带 `OKI_` 前缀；local-first；revision 乐观锁；已确认 JSON 文件原子写 + 环境变量认证 + 核心数据切片（收藏/历史/搜索历史）。

## Goals / Non-Goals

**Goals:**

- Docker 部署通过 `/data` 卷获得零外部依赖的服务端持久化。
- persistence-core 平台无关，后续 Netlify/Vercel/Cloudflare 只需新增平台 Adapter 复用全部核心与测试。
- 未配置环境变量的部署行为与现状完全一致。
- 同步覆盖全部用户数据：收藏、观看历史、搜索历史、设置、视频源、订阅（2026-12-10 用户确认从核心数据范围扩展）。

**Non-Goals:**

- 多用户、注册、找回密码。
- Upstash/SQLite Adapter 实现（接口已预留）。
- WebSocket 实时推送、媒体缓存。

## Decisions

### D1 包结构与依赖边界

```
packages/persistence-core/
  src/
    domain/        # UserState 类型、schemaVersion=1 校验（纯函数）
    auth/          # PBKDF2 校验、HMAC Session 签发/验证（Web Crypto）
    services/      # sync-handler：Request/Response -> {status, headers, body}，平台无关
    storage/       # StorageAdapter 接口 + FileStorageAdapter（node:fs/promises）
    platform/      # Express Adapter：req/res <-> Request/Response 转换、Cookie 解析
    index.ts
src/shared/sync/   # 客户端：syncClient、syncStore（zustand）、merge、backoff
```

核心规则：`domain/auth/services/storage` 禁止 import Express 类型与平台专属上下文；`platform/` 是唯一允许依赖 Express 的子目录（它就是 Adapter 本身）。FileStorageAdapter 依赖 `node:fs/promises`（存储 Adapter 本来就是平台相关的，roadmap 禁的是核心 Handler 直接碰 fs）。

理由：镜像运行时已含 express 与 node 22，本方案零新增 npm 运行时依赖；构建走 tsup（同 cms-core 模式），`Dockerfile` 增加 `COPY --from=builder` 拷贝 persistence-core 构建产物。

### D2 存储：单 JSON 文件原子写 + 进程内串行化

- 文件：`/data/persistence/<userId>/state.json`，内容即 `StoredUserState`（`{ userId, revision, state, updatedAt }`）。
- 写入：同目录写 `<name>.tmp` 后 `fs.rename`，保证原子性；单管理员单文件，无跨文件一致性需求。
- CAS（compareAndSetUserState）：单进程内用 promise 链串行化读写（`queue = queue.then(...)`），在临界区内读 revision、比较、写盘，保证乐观锁原子性；无需文件锁。
- 启动时文件不存在 → 未初始化；JSON 解析失败或 schema 校验失败 → 返回损坏状态（`STORAGE_UNAVAILABLE` + 健康检查失败），拒绝覆盖写入并把原文件改名 `.corrupt` 留存，绝不静默清空。

备选：SQLite（roadmap Phase 4 原计划）——单管理员、≤2 MiB 文档、800ms 防抖的量级下无收益，且 node:sqlite 在 Node 22 为实验 API、better-sqlite3 引入原生编译依赖，违背镜像可复现构建要求。接口不变，后续需要可无缝替换。

### D3 认证：PBKDF2 哈希 + HMAC Session

- `ADMIN_PASSWORD_HASH` 格式：`pbkdf2$<iterations>$<saltHex>$<hashHex>`（PBKDF2-SHA256，默认 100000 迭代，Web Crypto 实现，登录时解析格式并校验；解析失败 = 配置错误，storage-status 报 `available: false`）。生成命令写入文档并提供 `scripts/generate-admin-hash.mjs`，禁止手写明文。
- Session：`base64url(JSON payload).base64url(HMAC-SHA256(payload, SESSION_SECRET))`；payload `{ sub: "admin", iat, exp }`，默认有效期 7 天。密码变更失效：Session 校验额外比对 payload 中的 `pwd` 字段（`SHA-256(ADMIN_PASSWORD_HASH)` 前 16 字节），改密码 → 旧 Session 全部失效。
- Cookie：`HttpOnly`、`SameSite=Lax`、`Path=/`；仅当请求经 HTTPS（`X-Forwarded-Proto: https` 或 TLS 直连）时附加 `Secure`。理由：Docker 自托管大量运行在 `http://<内网IP>:3000`，强制 Secure 会让 Cookie 永不落盘、同步直接不可用。
- 限流：登录接口 per-IP 内存滑窗计数（如 15 分钟内失败 ≥5 次则拒绝至窗口结束），无新依赖。
- 双开关语义：`ADMIN_PASSWORD_HASH` 与 `SESSION_SECRET` 均已配置才 `configured: true`；只配其一 → `configured: false` 且启动日志警告。

备选：首启引导页设置密码（真零配置）——多一套引导流程与 UI，本批不做；环境变量与 roadmap M2 设计一致。

### D4 HTTP 路由与 nginx

- `proxy-server.js` 挂 `express.json({ limit: '2mb' })` + `/api/auth/*`、`/api/sync`、`/api/storage-status`，并挂载在现有全局 `cors({ origin: '*' })` 之前：持久化 API 与前端同源（nginx 同域转发），不发送 CORS 头，凭 Cookie 认证天然不暴露给跨站读取；`/proxy` 保持现状。
- `nginx.conf` 新增 `location /api/ { proxy_pass http://localhost:3001; }`（复用现有 proxy 头与超时配置）。
- 错误响应统一 `{ code, message, retryable }`，错误码集合沿用 roadmap 7.2。

### D5 客户端同步：store 订阅式采集，零侵入

- `src/shared/sync/syncStore.ts`（zustand）：`{ enabled, status, serverRevision, lastSyncAt, pendingCount, lastError }`。
- 采集方式：`syncClient` 用 `store.subscribe` 监听 `favoritesStore`、`viewingHistoryStore`、`searchStore` 三个 store，任一变化 → 组装核心 UserState（favorites + viewingHistory + searchHistory）→ 800ms 防抖合并 → `PUT /api/sync`（带 `If-Match: revision`）。理由：三 store 的 action 完全不改，删除/清空操作天然触发同步，测试面最小。
- revision 管理：PUT 成功存返回的 `revision`；409 `REVISION_CONFLICT` → GET 拉取服务端状态 → merge → 重试一次；再冲突 → 进入 `conflict` 状态提示用户（单管理员双设备场景已足够）。
- 启动流程：`GET /api/storage-status` → configured 才继续 → `GET /api/auth/session` → 已登录则 `GET /api/sync`：空则上传本地；非空则与本地 merge 后双写（本地 set + 服务端 PUT）。
- merge 规则（`merge.ts` 纯函数）：收藏按稳定 ID 以较新 `updatedAt` 胜出；观看历史按 `getHistoryItemKey` 逐项以较新 `timestamp` 胜出；搜索历史按查询串去重、时间倒序、受客户端最大条数限制。
- 退避：指数退避（1s 起，×2，上限 60s），网络恢复或窗口到期后重试；失败不回滚本地（local-first 由采集方式天然保证——本地早已写入）。
- authStore 改造：`login()` 检查同步层 `enabled`——启用时调 `POST /api/auth/login`（服务端校验，成功后触发启动合并）；未启用走现有 `OKI_ACCESS_PASSWORD` 路径不变。两套密码独立生效：`OKI_ACCESS_PASSWORD` 继续做客户端访问控制，持久化密码只保护同步 API。

### D6 设置 UI

设置页新增「数据同步」区块：模式标识（本地/服务端同步）、管理员登录/退出入口、最后同步时间、待同步计数、错误摘要与重试按钮。按仓库规范先经 open-design 出设计稿（桌面/暗色/移动 430px 三态），确认后实施。现有登录弹窗（`OKI_ACCESS_PASSWORD`）流程不变。

### D7 Docker 与文档

- `docker-compose.yml`：`volumes: ouonnkitv-data:/data`，新增 `ADMIN_PASSWORD_HASH`/`SESSION_SECRET` 环境变量（默认空 = 本地模式）。
- `docs/deployment.md`：Docker 章节新增数据卷与持久化配置说明，列出对所有部署方式的影响；`docs/configuration.md`：两个新环境变量、hash 生成命令、HTTP 部署的 Cookie/安全提示。
- `docs/roadmap/server-persistence.md`：决策记录新增一行（首发平台由 Vercel 调整为 Docker），当前阶段、Phase 4 状态同步更新。

### D8 全量同步范围与合并语义（设置/视频源/订阅）

2026-12-10 用户确认扩展同步范围。三类数据与核心数据的合并语义不同，因它们没有逐条 `updatedAt`：

- **设置**（`settingStore`）：整体按版本计数 `settingsVersion` 胜出（每次设置变更 +1，计数随 persist 保存）。两侧计数相等且内容不同时取服务端，保证幂等收敛；首次上传时本地计数高即本地上传。
- **视频源**（`apiStore`：`videoAPIs` + `adFilteringEnabled`）：按 `id` 并集；同 id 内容冲突时取 `sourcesVersion` 计数较高一侧的条目。订阅自动刷新会重写源列表 → 计数随每次变更 +1，防抖合并后正常上传。
- **订阅**（`subscriptionStore`：`subscriptions`）：按 `id` 并集；同 id 冲突按 `subscriptionsVersion` 计数高者胜出。订阅的刷新元数据（`lastRefreshedAt` 等）随条目一起同步，跨设备展示无害。

版本计数放在各自 store 的持久化状态里，由 store action 递增（同步回写路径 `applyingRemote` 不递增，防回环膨胀）。服务端 `UserState` schemaVersion 保持 1：新字段全部 optional（`settings`/`videoSources`/`subscriptions`/三个版本计数），旧客户端不传即不参与合并，向前兼容。

### D9 回前台拉取合并（visibilitychange）

纯事件驱动上传存在只读端盲区：长期开着的标签页本地无修改就永远拉不到服务端更新。补一个最小拉取机制：`document` `visibilitychange` 回到前台且 `enabled` 且本地无待传变更（`pendingCount === 0` 且非 syncing）时 GET `/api/sync`——revision 相同直接返回，不同则合并回写本地并对齐 revision。不做长轮询/WebSocket（Non-Goal 不变）；拉取失败静默，不打扰用户。

### D10 删除墓碑（Tombstone）

2026-12-10 用户确认补齐。机制：

- **记录**：删除动作发生时立即记墓碑 `{ id: "<scope>:<key>", deletedAt: <epoch ms> }`，独立持久化 store（`ouonnki-tv-sync-tombstones`），离线/本地模式删除也不丢。记录点在 store 删除 action 内（非订阅 diff）：收藏 `removeFavorite/removeFavorites/clearFavorites`、历史 `removeViewingHistory/removeViewingHistoryItem/clearViewingHistory`、搜索 `removeSearchHistoryItem/clearSearchHistory`、视频源 `removeVideoAPI/removeSubscriptionSources/resetVideoSources`、订阅 `removeSubscription/clearSubscriptions`。`<scope>` 前缀避免跨集合键冲突；搜索按内容、历史按稳定键、其余按条目 id。
- **同步**：墓碑数组随 UserState 上传/下载（optional 字段 `tombstones`，schemaVersion 仍为 1）；合并取两侧并集（同 id 取较新 deletedAt）。
- **决胜**：合并后的条目先按原规则合并，再按墓碑过滤——条目时间戳 > `deletedAt` 的保留（删除后重新添加/重新产生的历史胜出，`importSources` 恒打 `updatedAt`，源的重新播种也覆盖），否则丢弃。收藏/搜索/源比 `updatedAt`（源兼容 Date/string），历史比 `timestamp`。
- **保留期**：TTL 30 天，上传与合并时剪枝，防无限增长；离线超 30 天的设备可能复活已删条目（接受，单用户场景）。
- 设置无删除语义，不参与墓碑。

## Risks / Trade-offs

- [删除不传播 → 已由 D10 Tombstone 解决] 设备 A 删除后设备 B 合并复活的限制由墓碑机制覆盖；残余风险只剩离线超过 TTL（30 天）的设备。
- [设置平局静默取服务端] 两侧 settingsVersion 相等且内容不同 → 取服务端，先上传侧的离线改动被覆盖；单用户在线使用计数单调，几乎不触发（见 D8）。
- [HTTP 明文部署] 非 HTTPS 下 Session Cookie 可被同网络嗅探 → 缓解：文档明确提示生产建议反代 TLS；密码本身不落 Cookie，泄露仅影响同步数据。
- [revision 与文件一致性] 进程崩溃于 rename 前 → tmp 文件残留：无害，下次写入覆盖；启动清理 `*.tmp`。
- [2 MiB 上限] 超长历史用户上传被拒 → `PAYLOAD_TOO_LARGE` + 界面提示清理历史/导出备份，本地数据不受影响。
- [订阅式采集的性能] 每次 store 变化组装 UserState 序列化 → 800ms 防抖 + 仅在 enabled 且登录后挂订阅，量级为 KB 级，可忽略。
- [compose 环境变量误配] 只配其一 → `configured: false` + 启动日志警告，避免半启用状态出现认证与存储不一致。

## Migration Plan

1. 纯增量发布：未配置新环境变量的部署（包括预构建镜像用户）行为与现状一致，无迁移动作。
2. 启用路径：设置两个环境变量 → `docker compose up -d --force-recreate` → 登录 → 首次同步自动上传本地数据。
3. 回滚：清空两个环境变量并重建容器即回到本地模式；`/data` 卷数据保留，重新配置后可恢复。
4. 数据格式自带 `schemaVersion`，未来迁移在读取路径按版本处理，损坏文件走 `.corrupt` 留存策略。

## Open Questions

- 「数据同步」区块的最终视觉布局（open-design 设计稿阶段确认，不影响契约与任务结构）。
- 是否为 Session 有效期提供环境变量（默认 7 天定死；有需求再加，避免配置面膨胀）。
