# 视频源管理 Specification

## Purpose

视频源的增删改、批量导入导出与校验，全部由 `@ouonnki/cms-core` 的 `source/` 模块以纯函数提供，应用侧 store 只做持久化与订阅。

## Requirements

### Requirement: 纯函数存储操作

源存储操作（`addSource`/`removeSource`/`updateSource`/`toggleSource`/`setSourceEnabled`/`selectAllSources`/`deselectAllSources`）SHALL 为纯函数，返回新 SourceStore，不改入参。

#### Scenario: 添加重复源

- **WHEN** addSource 遇到 id 相同或 name+url 相同的既有源
- **THEN** 更新该源而不是新增

### Requirement: 导入校验与默认值

`importSources` SHALL 对每个源先 `validateSource`：无效源默认跳过（`skipInvalid: true`）并计入 `skipped` 与 errors；有效源补全默认值（`detailUrl` 回退 url、`timeout` 3000、`retry` 3、`isEnabled` true），按 id 或 name+url 去重后入库，返回 `ImportResult`（imported/skipped/errors）。

#### Scenario: 批量导入混合有效性

- **WHEN** 导入 3 个源，其中 1 个 URL 非法、1 个与既有源重复
- **THEN** imported=1、skipped=2，errors 记录跳过原因

### Requirement: 单源校验规则

`validateSource` SHALL 校验：name 非空、url 非空且为合法 URL、detailUrl（可选）为合法 URL、timeout/retry（可选）为非负数；返回 `{ valid, errors }`。

#### Scenario: URL 格式无效

- **WHEN** 源 url 为 "not-a-url"
- **THEN** valid=false，errors 含「源URL格式无效」

### Requirement: 环境变量种子初始化

公开环境变量 `OKI_INITIAL_VIDEO_SOURCES` 与 `OKI_INITIAL_CONFIG` SHALL 在应用启动时种入初始源/订阅（走 `getPublicEnv` 通道，Docker 运行时配置优先）；其内容指纹（`getInitialContentConfigId`）变化时 SHALL 触发一次重新初始化，内容未变时 MUST NOT 重复初始化。

#### Scenario: 配置变化后重启

- **WHEN** OKI_INITIAL_VIDEO_SOURCES 内容变更后应用启动
- **THEN** 重新执行环境源初始化并更新指纹
