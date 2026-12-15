# 更新与版本公告 Specification

## Purpose

统一版本真值源与更新提示体系：区分「发布说明」（本次部署相对用户上次访问）与「上游更新提示」（远端 manifest 高于本地运行版本）两个正交概念。设计决策记录见 `docs/design/update-module.md`。

## Requirements

### Requirement: package.json 是唯一版本真值源

`package.json` 的 `version` SHALL 是唯一版本真值源，构建期经 Vite `define` 注入 `__APP_VERSION__`，运行期只读；代码 SHALL NOT 出现第二份版本常量。

#### Scenario: 构建期注入

- **WHEN** 应用构建
- **THEN** `__APP_VERSION__` 等于 package.json 的 version

#### Scenario: 一致性守卫

- **WHEN** 运行单测
- **THEN** 断言 changelog.json `releases[0].version === package.json.version`，且 releases 严格递减无重复

### Requirement: changelog 数据外置

发布日志 SHALL 存于仓库根 `changelog.json`（schema 1，`releases` 倒序，条目含 `version`/`date`/`title`/`highlights`），经 JSON import 打入 bundle（PWA/离线可用，零启动网络请求）；发版只改这一个文件。

#### Scenario: 新增版本条目

- **WHEN** 发新版本
- **THEN** 仅在 changelog.json 头部新增条目，不改组件源码

### Requirement: 首访静默，更新后弹发布说明

发布说明判定 SHALL 满足：首访（`lastSeenVersion === null`）不弹窗并静默记录当前版本；仅当 `running > lastSeen` 且系统设置「自动显示更新日志」开启时弹 ChangelogDialog，关闭后记录 `running`。本地状态存 `ouonnki-tv-update-state`（persist v2），旧 key `ouonnki-tv-version-store` 不迁移不读取。

#### Scenario: 首次访问

- **WHEN** 新用户首次打开
- **THEN** 无弹窗，`lastSeenVersion` 写入当前运行版本

#### Scenario: 部署更新后首访

- **WHEN** 运行版本高于已看版本且开关开启
- **THEN** 弹发布说明；关闭后记录当前版本，刷新不再弹

### Requirement: 上游更新检测为可选增强

上游检测 SHALL 由公开环境变量 `OKI_UPDATE_MANIFEST_URL` 控制：未配置时零网络请求，行为退化为纯本地；已配置时启动后 fetch 一次（5s 超时，失败静默，可经请求代理回退），`compareSemver(远端, 本地) > 0` 才提示。横幅可关闭并按版本记忆（同一版本关闭后不再出现，新版本重新出现）。

#### Scenario: 未配置环境变量

- **WHEN** 部署未设置 OKI_UPDATE_MANIFEST_URL
- **THEN** 不发起任何 manifest 请求，无横幅

#### Scenario: 关闭横幅后

- **WHEN** 用户关闭 v2.2.0 的横幅并刷新
- **THEN** v2.2.0 不再提示；上游出现 v2.3.0 时重新提示

### Requirement: 发版三方一致校验

发版 SHALL 保证 tag = package.json version = changelog.json 最新条目，由 `scripts/validate-release.mjs` 在 tag push（`validate-release.yml`）与手动 workflow_dispatch 时校验，不一致即失败。

#### Scenario: 版本不一致

- **WHEN** tag v2.2.0 而 changelog.json 最新条目为 2.1.0
- **THEN** 校验脚本 exit 1，列出不一致项

#### Scenario: 手动触发留空版本

- **WHEN** 通过 workflow_dispatch 手动触发且 version 输入留空
- **THEN** 仅校验 package.json 与 changelog.json 一致，不比较 tag 版本

### Requirement: 横幅遵循设计语言

更新横幅 SHALL 按 design-language 规范渲染为内容列内与内容卡同缘的 Surface 卡片。

#### Scenario: 横幅出现位置

- **WHEN** 检测到上游新版本
- **THEN** 横幅渲染在内容列顶部（SidebarInset 内），与内容卡同左右缘、同 8px 间距，不跨 sticky 侧栏带

### Requirement: 发版自动创建 GitHub Release

tag 推送触发的完整流水线（校验、测试、镜像构建发布）全部通过后，SHALL 自动创建对应版本的 GitHub Release：标题与正文由 changelog.json 最新条目生成（标题 `v<version> – <title>`，正文按 Highlights/Fixes/Breaking Changes 分节，缺失小节省略），正文 SHALL 附带本版本镜像的拉取引用（registry 地址 + 版本 tag）；changelog.json 最新条目版本与 tag 不一致时 SHALL 失败退出且不创建 Release；Release 已存在时 SHALL 幂等跳过而不失败。非 tag push 的流水线 SHALL NOT 创建 Release。

#### Scenario: tag 流水线全绿

- **WHEN** tag `v*.*.*` 推送且整条流水线（含镜像构建发布）成功
- **THEN** GitHub 上出现该版本的 Release，内容来自 changelog.json 最新条目，正文含 `docker pull` 可用的镜像引用

#### Scenario: changelog 与 tag 不一致

- **WHEN** tag 为 v2.2.0 而 changelog.json 最新条目 version 为 2.1.0
- **THEN** Release 生成失败，不创建 Release

#### Scenario: Release 已存在

- **WHEN** 同一 tag 的 Release 已存在（如流水线重跑）
- **THEN** 跳过创建且 job 成功，不覆盖已有 Release

#### Scenario: 分支推送

- **WHEN** main/develop 分支推送触发流水线
- **THEN** 不创建任何 Release
