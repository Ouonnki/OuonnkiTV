## ADDED Requirements

### Requirement: 单独启用直播

用户 SHALL 可以启用直播、导入 M3U、按组浏览、切台、失败后重试、查看 EPG 并收藏频道。直播记录 MUST 与点播分开。

#### Scenario: 直播切台

- **WHEN** 用户播放一个频道，切到另一频道并添加收藏
- **THEN** 停止原流，仅更新直播收藏和直播记录，不生成点播进度
