# Tasks

## 1. persistence-core 骨架与域模型

- [x] 1.1 创建 `packages/persistence-core`（tsup 构建、tsconfig、workspace 接线，模式对齐 cms-core），`pnpm build` 通过
- [x] 1.2 实现 `domain/user-state`：核心数据 UserState（`schemaVersion: 1`、`revision`、`updatedAt`、favorites/viewingHistory/searchHistory）Schema 校验与错误分类（缺字段/类型错/超版本），vitest 单测覆盖合法样例与每类非法样例

## 2. 文件存储 Adapter

- [x] 2.1 实现 `storage/StorageAdapter` 接口与 `FileStorageAdapter`（`/data/persistence/<userId>/state.json`，tmp+rename 原子写、进程内 promise 链串行化 CAS、启动清理 `*.tmp`），单测覆盖首建、CAS 成功、revision 冲突、并发写串行
- [x] 2.2 实现损坏防护与 `healthCheck`：JSON 解析失败或校验失败时改名 `.corrupt` 留存、报告不可用、拒绝覆盖写，单测覆盖损坏文件、只读目录、目录缺失自愈

## 3. 认证

- [x] 3.1 实现 PBKDF2 校验（`pbkdf2$<iter>$<salt>$<hash>` 格式解析 + 常量时间比较）与 HMAC Session（7 天过期、`pwd` 指纹绑定、篡改/过期判定），单测覆盖登录成败、Session 过期、改密码后旧 Session 失效、签名篡改
- [x] 3.2 实现 per-IP 登录限流（15 分钟窗口，失败 ≥5 次拒绝），单测覆盖窗口内锁定与窗口恢复
- [x] 3.3 新增 `scripts/generate-admin-hash.mjs` 交互式生成 `ADMIN_PASSWORD_HASH`，手工运行验证输出可被 3.1 校验接受

## 4. HTTP Handler 与 Express Adapter

- [x] 4.1 实现 `services/` 平台无关 Handler（storage-status/auth login/logout/session/sync GET/PUT/DELETE，统一 `{ code, message, retryable }` 错误码，2 MiB 上限，秘密不外泄），单测覆盖每个接口的成败路径与错误码
- [x] 4.2 实现 `platform/express` Adapter（Request/Response 转换、Cookie 解析、HTTPS 检测附加 Secure、`express.json({ limit: '2mb' })`），集成测试用 node http 起真实 Express app 断言 Set-Cookie 属性与状态码

## 5. Docker 接入

- [x] 5.1 `proxy-server.js` 挂载 `/api` 路由（置于全局 cors 之前），`nginx.conf` 新增 `location /api/` 转发，`Dockerfile` 增加 persistence-core 产物 COPY，本地 `docker build` 成功且 `/api/storage-status` 返回 `configured: false`（未配 env 时）
- [x] 5.2 `docker-compose.yml` 增加 `ouonnkitv-data:/data` 卷与 `ADMIN_PASSWORD_HASH`/`SESSION_SECRET` 透传；本地起容器配置双变量后冒烟验证：login 下发 HttpOnly Cookie、写入 state.json 落在卷内、`docker compose down/up` 后数据保留

## 6. 客户端同步层

- [x] 6.1 实现 `src/shared/sync/merge.ts` 纯函数（收藏按稳定 ID 取较新、历史按 `getHistoryItemKey` 取较新、搜索历史去重限长），单测覆盖双端并集、进度覆盖、清空方胜出
- [x] 6.2 实现 `syncStore`（enabled/status/serverRevision/lastSyncAt/pendingCount/lastError）与 `syncClient`（三 store 订阅采集、800ms 防抖、指数退避 1s→60s、`If-Match` 上传、409 拉取合并重试一次、AUTH_REQUIRED 暂停保留队列），vitest 用 fake timers + fetch mock 单测覆盖离线入队、恢复重试、冲突合并重试、Session 过期暂停

## 7. 启动流程与 authStore 分支

- [x] 7.1 改造 `authStore`：storage-status `configured: true` 时 login/logout 走服务端接口，未配置走现有 `OKI_ACCESS_PASSWORD` 路径；登录成功后触发启动合并（服务端空→上传本地；非空→merge 双写）。单测覆盖两种模式互不干扰、服务端登录失败不落本地 token

## 8. 设置 UI（设计先行）

- [x] 8.1 open-design 出「数据同步」区块设计稿（模式标识、登录/退出、最后同步时间、待同步数、错误摘要与重试），交用户确认
- [x] 8.2 按确认稿在设置页实现该区块（布局卡片用 `Surface`，遵守设计语言 spec），完成桌面/暗色/移动 430px 三态截图自查
- [x] 8.3 新增桌面/平板/移动三端正向路径 e2e（未配置时区块显示本地模式；已配置时登录并出现同步成功状态），测试执行委派 mistral

## 9. 验证、文档与收尾

- [x] 9.1 更新 `docs/deployment.md`（Docker 数据卷与持久化配置、对 Compose/预构建镜像/run 各部署方式的影响）、`docs/configuration.md`（两个新环境变量、hash 生成命令、HTTP 部署安全提示）、`docs/roadmap/server-persistence.md`（决策记录新增首发平台调整、勾选里程碑），逐条核对文档命令可执行
- [x] 9.2 全量回归：`pnpm lint`、`pnpm test`、`pnpm build` 通过，构建产物与 runtime-config 扫描确认无 `ADMIN_PASSWORD_HASH`/`SESSION_SECRET` 值
- [x] 9.3 Docker 全链路验证：未配置环境变量回归现状行为；已配置走完 登录→收藏→重建容器→数据保留→双设备冲突合并 全流程

## 10. 全量同步范围扩展（设置/视频源/订阅）与回前台拉取

- [x] 10.1 三个 store 增加版本计数（`settingStore.settingsVersion`、`apiStore.sourcesVersion`、`subscriptionStore.subscriptionsVersion`），每次用户/订阅刷新变更 +1，persist 保存，同步回写路径不递增
- [x] 10.2 persistence-core `UserState` 扩展 optional 字段（`settings`/`videoSources`/`subscriptions`/三个版本计数）+ 结构校验 + 单测；schemaVersion 保持 1 向前兼容
- [x] 10.3 客户端 `merge.ts` 扩展合并语义（设置按计数整体胜出、视频源/订阅按 id 并集+计数决胜）+ 单测
- [x] 10.4 `syncClient` 扩展 buildUserState/订阅采集/一致比较覆盖新字段；新增 `visibilitychange` 回前台拉取合并（本地干净时 GET+合并，失败静默）+ 单测
- [x] 10.5 设置页「数据同步」文案更新覆盖全量范围
- [x] 10.6 回归：`pnpm lint`/`pnpm test`/`pnpm build`；e2e 断言 PUT 请求体含设置与视频源（mistral 执行）
- [x] 10.7 Docker 冒烟扩展：设备甲预置视频源/设置，全链路后设备乙收敛包含视频源与设置

## 11. 删除墓碑（Tombstone）

- [x] 11.1 新增持久化 `tombstoneStore`（`ouonnki-tv-sync-tombstones`）+ 各集合删除动作记录墓碑（收藏/历史/搜索/视频源/订阅，含 clear/reset），离线也生效 + 单测
- [x] 11.2 persistence-core `UserState` 增加 optional `tombstones`（`{id, deletedAt}` 数组）+ 校验 + 单测；schemaVersion 保持 1
- [x] 11.3 `merge.ts` 墓碑并集（同 id 取新）、按时间戳过滤条目（新者胜墓碑）、TTL 30 天剪枝 + 单测
- [x] 11.4 `syncClient` 上传携带墓碑、合并回写墓碑、订阅 tombstoneStore、contentEquals 覆盖墓碑 + 单测
- [x] 11.5 回归：lint/test/build；e2e PUT 断言含 tombstones（mistral）；Docker 冒烟扩展墓碑场景（A 墓碑 B 收敛后不复活）
- [x] 11.6 文档：design.md D10 与风险表、roadmap 决策记录更新墓碑落地

## Workflow follow-up

- 全部任务完成后按 `/openspec-archive-change` 归档变更并同步主 spec
- 测试执行按仓库规范委派 mistral（T3 `delegate_task`，role=test），不亲自跑
