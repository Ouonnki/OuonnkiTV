## ADDED Requirements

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
