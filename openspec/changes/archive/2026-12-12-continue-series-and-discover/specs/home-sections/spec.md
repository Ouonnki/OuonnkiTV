## ADDED Requirements

### Requirement: 可配置首页

用户 SHALL 能固定 TMDB 筛选和单源分类，调整顺序、隐藏和重置。地区、综艺和每周新番可单独启用并从条目进入详情和选源。

#### Scenario: 未配置 TMDB

- **WHEN** 用户在 CMS 目录中固定分类
- **THEN** 返回首页可见并可直达该分类，刷新仍保留

#### Scenario: 选日追番

- **WHEN** 用户启用新番日历并切换日期
- **THEN** 只展示当前选择日期的结果，可以打开相应的详情
