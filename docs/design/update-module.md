# 更新与版本公告模块重设计

> 状态：Accepted（Phase A/B/C 已实施；Phase C 的服务端 manifest 缓存仍推迟）
> 最后更新：2026-12-15
> 前置约束：无需兼容现有实现，`ouonnki-tv-version-store` 本地数据与硬编码 `VERSION_UPDATES` 数组全部废弃。

## 1. 背景与现状问题

现有更新模块 = `versionStore.ts` 硬编码 changelog 数组 + `UpdateModal.tsx` + `MainLayout.tsx` 启动检查 + 设置页「关于」手动入口。对照产品目标（可 Fork、一键部署、默认零配置、本地优先），存在四个问题：

1. **版本号双源漂移**：`package.json` 为 2.0.0，store 内 `LATEST_VERSION` 为 2.0.5，已经不一致。
2. **编译期硬编码 changelog 无法感知上游新版本**：模块只能展示「本次部署已包含的变更」，对 Docker/静态托管/fork 用户不存在「上游有新版可拉取」的检测能力。
3. **新访客首访即弹窗**：`lastViewedVersion` 初始 1.0.0，`hasNewVersion()` 恒真。
4. **发版成本高**：每次发版需手改 store 源码数组头部，无守卫，容易漏。

## 2. 设计目标

- `package.json` 的 `version` 是唯一版本真值源，构建期注入，运行期只读。
- changelog 是数据不是代码：仓库内一份 JSON，发版只改这一个文件。
- 区分两个正交概念：
  - **Release Notes（发布说明）**：本次部署相对用户上次访问新增了什么 → 启动弹窗，条件触发。
  - **Update Available（有新版）**：远端 manifest 版本 > 本地运行版本 → 顶栏横幅，可关闭。
- 首次访问不弹窗。
- 更新检测为可选增强：不配置环境变量时行为与现状接近（零网络请求、零配置成本），符合「不提高一键部署门槛」红线。
- fork 用户默认只看到自己的 changelog，不被上游内容误导。

## 3. 架构

```
package.json (version) ──构建期 vite define──> __APP_VERSION__
                                                    │
changelog.json (仓库根, schema 版本化) ──JSON import──> releaseNotes 模块
                                                    │
                    ┌───────────────────────────────┤
                    ▼                               ▼
          ReleaseNotes 判定                 UpdateCheck（可选）
          shouldShowReleaseNotes(            OKI_UPDATE_MANIFEST_URL
            running, lastSeen)               fetch + semver 比较
                    │                               │
                    ▼                               ▼
             ChangelogDialog                 UpdateBanner
                                                    │
                    └──── localStorage: ouonnki-tv-update-state (schema 2)
```

## 4. 组件设计

### 4.1 版本真值源（Phase A）

- `vite.config.ts`：`define: { __APP_VERSION__: JSON.stringify(pkg.version) }`。
- `src/types/global.d.ts` 补 `declare const __APP_VERSION__: string`。（实施调整：声明实际放在 `src/shared/store/updateStore.ts`）
- 删除 store 内 `LATEST_VERSION` 与 `currentVersion` 概念，运行版本一律读 `__APP_VERSION__`。

### 4.2 changelog 数据文件（Phase A）

仓库根 `changelog.json`，Vite 原生 JSON import，打入 bundle（PWA/离线可用，无启动网络请求）：

```json
{
  "schema": 1,
  "releases": [
    {
      "version": "2.1.0",
      "date": "2026-12-09",
      "title": "……",
      "highlights": ["……"],
      "fixes": ["……"],
      "breaking": ["……"],
      "links": [{ "label": "……", "href": "https://……" }]
    }
  ]
}
```

- `releases` 按版本倒序，`version` 语义化版本（`x.y.z`），`fixes`/`breaking`/`links` 可省略。
- 旧 `VersionUpdate.features` 字段更名 `highlights`，旧数据一次性人工迁移进 JSON。

### 4.3 一致性守卫（Phase A）

单测断言两件事，防止再次漂移：

- `changelog.json` 的 `releases[0].version === package.json` 的 `version`。
- `releases` 内版本严格递减且无重复。

### 4.4 发布说明判定（Phase A）

纯函数便于单测与 e2e：

```ts
// releases 展示给用户的过滤：只列 lastSeen 之后的版本
function shouldShowReleaseNotes(running: string, lastSeen: string | null): boolean {
  return lastSeen !== null && compareSemver(running, lastSeen) > 0
}
```

- **首访**：`lastSeen === null` → 不弹窗，且写入 `lastSeen = __APP_VERSION__`。
- **部署更新后首访**：`running > lastSeen` → 弹 ChangelogDialog，关闭时写入 `lastSeen = running`。
- `compareSemver` 自实现约 15 行，不新增依赖。
- 现有系统设置 `isUpdateLogEnabled` 开关继续生效：关闭时不弹（判定前置条件）。

### 4.5 本地状态（Phase A）

```jsonc
// localStorage key: ouonnki-tv-update-state
{
  "schema": 2,
  "lastSeenVersion": "2.1.0",     // 已看过发布说明的运行版本
  "dismissedUpstream": "2.2.0"    // Phase B：已手动关闭的上游横幅版本
}
```

- 旧 key `ouonnki-tv-version-store` 不迁移不读取，视为废弃数据（体积极小，不清理）。

### 4.6 上游更新检测（Phase B，可选增强）

- 新公开环境变量 `OKI_UPDATE_MANIFEST_URL`，加入 `PUBLIC_ENV_KEYS`，走现有 `getPublicEnv` 通道（Docker 运行时配置优先，其次 Vite 构建期注入）。
- 未配置 → 完全不发起请求，模块行为退化为 Phase A。
- 已配置 → 启动后 `AbortController` 5s 超时 fetch 一次，失败静默（`console.debug`），不影响任何本地功能。
- 远端 manifest 复用 4.2 的 schema，仅要求含 `releases[0].version`。
- `compareSemver(remote, __APP_VERSION__) > 0` 且 `remote !== dismissedUpstream` → 顶栏 UpdateBanner：文案「上游有新版本 vX.Y.Z」+ 跳转链接（manifest 的 `links` 或默认仓库 Releases 页）+ 关闭按钮（写入 `dismissedUpstream`，新版本出现时重新出现）。
- 目标地址需允许跨域（`raw.githubusercontent.com` 满足）；代理回退列为 Phase C 可选项，不阻塞。
- 官方 docker-compose 示例默认带 `OKI_UPDATE_MANIFEST_URL=https://raw.githubusercontent.com/Ouonnki/OuonnkiTV/main/changelog.json`；fork 用户不配置即与上游解耦。

### 4.7 UI 与集成点

- `ChangelogDialog`（近期已重构）整体保留，数据源换成 JSON import。
- 新增轻量 `UpdateBanner`（Phase B），挂在 MainLayout 顶部，遵循现有视觉语言。
- 展示形式与位置经 OpenDesign 跨平台线框原型评审（项目 `ouonnkitv-update-banner`，12 组合对比），2026-12-09 初选 A×1（导航栏正下方全宽细条）；实测后发现 sticky 浮动侧栏（`variant="floating"`）与该位置结构性冲突——侧栏 rail（x 8..58）盖住横幅左半段、文案按整宽居中偏离内容列中心。终版改为 **B×1：内容列顶部同宽卡片**（挂在 SidebarInset 内容列内，与内容卡同左右缘、同 8px 间距、同 `rounded-lg border bg-sidebar shadow-sm` 卡片语言），桌面/暗色/移动 430px 三态经预览浏览器截图验证对齐。移动端副标题超长截断、关闭钮 `aria-label` 保留完整文案不变。
- `MainLayout.tsx` 启动检查改为：读 update-state → 判定 release notes → （Phase B）异步 update check。
- 设置页「关于」手动入口保留，改为打开 ChangelogDialog。

## 5. 测试计划

| 层 | 用例 |
|---|---|
| 单测 | `shouldShowReleaseNotes`：首访/更新后/未更新/开关关闭 |
| 单测 | `compareSemver`：等号、跨 major/minor/patch、非法输入 |
| 单测 | changelog.json 一致性守卫（4.3） |
| 单测 | update-state 读写与 schema 校验 |
| e2e | 首访（清 localStorage）不弹更新弹窗 |
| e2e | 设置-关于入口打开 ChangelogDialog |
| e2e（Phase B） | `page.route` 拦截 manifest URL 模拟高版本 → 横幅出现；关闭后刷新不再出现 |

## 6. 分阶段实施

- **Phase A：真值源统一 + 数据外置 + 首访不弹**（纯前端，无新环境变量）
  改动：`changelog.json`（新）、`vite.config.ts`、`versionStore.ts` 重写（实施时更名 `updateStore.ts`）、`MainLayout.tsx`、`UpdateModal.tsx` 精简、`__APP_VERSION__` 声明并入 `updateStore.ts`、单测 ×4。
- **Phase B：上游检测横幅**
  改动：`runtimeEnv.ts`（PUBLIC_ENV_KEYS）、新 `useUpdateCheck` hook + `UpdateBanner`、e2e ×1、部署文档补 `OKI_UPDATE_MANIFEST_URL` 说明（同步更新 deployment.md / configuration.md）。
- **Phase C：发版防护与网络回退**
  - GitHub Action（`.github/workflows/validate-release.yml`）：tag push 时校验 tag = package.json = changelog.json 最新条目，脚本 `scripts/validate-release.mjs`（支持 workflow_dispatch 手动校验）。
  - GitHub Release 自动化（`ci-cd.yml` 的 `github-release` job）：tag 流水线全绿（needs build-and-push）后，`scripts/generate-release-notes.mjs` 从 changelog.json 最新条目生成标题与正文（含镜像 pull 引用），`gh release create` 创建 Release；已存在则幂等跳过。
  - manifest 拉取代理回退：直连失败且启用请求代理时经 `buildProxyRequestUrl` 重试（`fetchUpstreamUpdate` 可注入 fetch 便于单测）。
  - 服务端持久化落地后经管理端缓存 manifest：仍推迟，等服务端持久化 Phase 1 交付后评估。

## 7. 非目标

- 不做应用内自动升级/下载更新包（纯静态前端，无运行时自更新能力）。
- 不做多渠道灰度或按用户分发的版本公告。
- 不迁移旧 `ouonnki-tv-version-store` 数据。

## 8. 已确认决策（2026-12-09）

1. **首访不弹窗**：采用新语义，首次访问静默记录当前版本。
2. **docker-compose 示例默认指向上游 manifest**：官方镜像用户开箱即有更新检测；fork 用户可置空或改指自己的 changelog.json（文档已说明）。
3. **历史 changelog 全量迁移**：1.0.0–2.0.5 全部 19 条迁入 `changelog.json`，新增 2.1.0 条目承载本次变更。
