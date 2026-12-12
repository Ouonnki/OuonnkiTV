# @ouonnki/cms-core 引擎 Specification

## Purpose

无头（headless）、纯函数、事件驱动的 CMS 视频源聚合引擎，框架无关、独立发布为 `@ouonnki/cms-core`，供本应用与任意 JS/TS 项目复用。
## Requirements
### Requirement: 框架无关纯函数内核

核心模块 SHALL 不依赖 React/DOM，入口分为 `@ouonnki/cms-core`（客户端、搜索、聚合、解析、事件、适配器）、`/m3u8`（流处理）、`/source`（源管理）。M3U8 处理依赖 hls.js 时 SHALL 保持可选，缺失时核心功能不受影响。

#### Scenario: 无 hls.js 环境

- **WHEN** 使用方未安装 hls.js
- **THEN** 搜索、聚合、详情等核心 API 正常工作

### Requirement: 客户端与聚合搜索

`createCmsClient(config)` SHALL 提供统一客户端：`search`（单源）、`aggregatedSearch`（多源并发，支持 `concurrencyLimit` 与 AbortSignal 取消）、`listVideos`、`getDetail`、`parsePlayUrl`；聚合结果 SHALL 跨源去重。

#### Scenario: 多源并发聚合

- **WHEN** aggregatedSearch 以 3 个源、concurrencyLimit=2 搜索
- **THEN** 每时刻最多 2 个在途请求，完成后返回去重的聚合结果

#### Scenario: 中途取消

- **WHEN** 搜索进行中 AbortSignal 触发 abort
- **THEN** 停止后续请求，已发起请求不再计入结果

### Requirement: 单源分类目录请求

CMS 客户端 SHALL 支持按源、页码与可选分类请求无关键词视频列表，并读取源提供的分类。请求沿用代理、超时、重试与自定义源路径，支持传入取消信号。

#### Scenario: 按分类翻页

- **WHEN** 请求分类 7 的第 2 页
- **THEN** 发送包含 t=7、pg=2 的列表请求，返回带源标识的影片和分页信息

#### Scenario: 未指定分类

- **WHEN** 原有调用仅传视频源
- **THEN** 请求全部分类的第一页，不附加关键词，不额外请求分类接口

#### Scenario: 获取分类

- **WHEN** 源返回包含 type_id 和 type_name 的 class 数组
- **THEN** 客户端返回具有有效标识和名称的分类，缺失数组时不影响影片列表

### Requirement: 事件系统

客户端 SHALL 提供 `on(event, handler)`，搜索事件覆盖 `search:start/progress/result/complete/error/abort`，详情事件对应 `detail:*`；用完 MUST 调用 `client.destroy()` 清理监听。

#### Scenario: 搜索进度

- **WHEN** 某源返回结果
- **THEN** 触发 search:result，源全部结束后触发 search:complete

### Requirement: 网络适配器与代理策略可插拔

请求层 SHALL 经 `requestAdapter` 注入（默认 `createFetchAdapter`），代理策略 SHALL 可插拔（`createUrlPrefixProxyStrategy`、`createWhitelistProxyStrategy`、`createDirectStrategy`），引擎本身不感知部署环境。

#### Scenario: 切换代理策略

- **WHEN** 客户端配置 `createUrlPrefixProxyStrategy('/proxy?url=')`
- **THEN** 所有视频 API 请求经该前缀代理发出

### Requirement: 独立发布

包 SHALL 经 `pnpm --filter @ouonnki/cms-core build` 构建，npm 发布走 GitHub Actions 手动触发（Actions → Publish @ouonnki/cms-core → Run workflow），主仓 CI 不自动发包。

#### Scenario: 主仓改动不影响发布

- **WHEN** 仅改应用层代码
- **THEN** 不触发 npm 发布

### Requirement: 分集成对解析

引擎 SHALL 对有效播放地址和原始集名成对保留，过滤无效地址时同步移除对应名称。

#### Scenario: 无效地址夹在两集之间

- **WHEN** 第一、三集有效且第二集地址无效
- **THEN** 有效名称与地址一一对应，第三集仍标记为第三集

### Requirement: 逐源搜索结果

引擎 SHALL 向调用方传递可区分的逐源结果，保留原有聚合和增量行为。

#### Scenario: 空列表

- **WHEN** 一个源成功返回空列表，另一个源超时
- **THEN** 调用方可分别识别无匹配与超时
