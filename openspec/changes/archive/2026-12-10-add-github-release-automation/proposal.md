# Proposal: 发版自动创建 GitHub Release

## Why

tag 推送只产生 tag，GitHub Releases 页面为空，版本迭代不可见；changelog.json 目前只驱动应用内更新弹窗，不产生任何 GitHub 侧产物。发版流程需要一个权威、免手工、与发版校验同源的 Release 记录。

## What Changes

- 新增 `scripts/generate-release-notes.mjs`：读取 changelog.json 最新条目，校验其 version 与给定 tag 一致（不一致 exit 1），生成 Release 标题与 Markdown 正文（JSON 输出到 stdout）。
- `ci-cd.yml` 新增 `github-release` job：`needs: build-and-push`，仅在 tag push（`refs/tags/v*`）触发；用 GITHUB_TOKEN 执行 `gh release create`，幂等（Release 已存在则跳过）。镜像构建成功（全流水线绿）后才创建，保证 Release 与已发布镜像一一对应。
- 生成内容沿用人工创建 v2.1.0 Release 的格式：标题 `v<version> – <title>`，正文含 Highlights/Fixes/Breaking Changes（缺失小节省略）。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `update-module`: 新增「发版自动创建 GitHub Release」需求——tag 流水线全绿后由 changelog.json 最新条目自动生成并创建 GitHub Release，幂等；changelog.json 保持发版唯一编辑点。
