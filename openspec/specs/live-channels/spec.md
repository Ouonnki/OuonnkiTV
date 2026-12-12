# live-channels Specification

## Purpose
直播功能提供独立开关，支持用户导入自己的频道列表和电子节目单，按组浏览、切台、重试和收藏。直播不影响点播历史或观看进度。

## Requirements
### Requirement: 单独启用直播

用户 SHALL 可以启用直播、导入 M3U、按组浏览、切台、失败后重试、查看 EPG 并收藏频道。直播记录 MUST 与点播分开。

#### Scenario: 直播切台

- **WHEN** 用户播放一个频道，切到另一频道并添加收藏
- **THEN** 停止原流，仅更新直播收藏和直播记录，不生成点播进度
