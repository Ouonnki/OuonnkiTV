## Why

[Issue #42](https://github.com/Ouonnki/OuonnkiTV/issues/42) 希望点开指定视频源就能浏览并观看其片库。首页每个源只有一排推荐，直连搜索需要已知关键词，两处都无法逐页发现影片。

## What Changes

- 侧栏新增源浏览器，CMS 首页各源的「查看全部」直达该源。两种首页模式都能通过侧栏访问。
- 仅浏览已启用源，按源提供的分类和页码取片，点击海报直接进入该源的播放页。刷新和返回时保留筛选。
- 处理未配置、空目录、分类缺失、请求失败以及快速切换源的场景。

## Capabilities

### New Capabilities

- `source-browser` 提供单源目录浏览、分类筛选、翻页和播放。

### Modified Capabilities

- `cms-core-engine` 扩展列表请求，支持可选分类、取消信号和读取源分类。

## Impact

涉及 CMS 客户端、路由、侧栏、CMS 首页、列表视图和自动化测试。复用现有源配置、网络策略和播放器，不引入依赖或持久化变更。
