## Why

家庭共享实例需要独立进度和可控来源。迁移已有点播配置时需要清晰预览，直播还需要独立的频道与节目单入口。

## What Changes

- 管理员管理家庭成员，按用户分配点播源和内容过滤关键词，隔离本地与服务端记录及待同步数据。
- 支持更多点播配置格式，导入前说明重复和无效字段。
- 以独立开关提供 M3U 频道列表、切台、恢复、EPG 和收藏，不混入点播历史。

## Capabilities

### New Capabilities

- `household-accounts` 家庭账号、源授权、内容过滤和本地缓存隔离。
- `source-import-preview` 多格式导入与预览。
- `live-channels` 直播源、频道及节目单。

### Modified Capabilities

- `server-persistence` 增加成员登录和同步约束，旧管理员入口及无配置本地模式兼容。

## Impact

涉及各平台持久化入口、客户端会话和本地数据、源设置、播放器和独立直播页面。沿用现有构建部署和存储适配。
