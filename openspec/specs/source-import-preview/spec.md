# source-import-preview Specification

## Purpose
视频源导入允许用户预览多种常见配置，保留来源标识，明确展示重复记录、缺失字段和不支持的格式，确认后才会添加有效来源。

## Requirements
### Requirement: 点播源格式识别

源导入 SHALL 识别现有及其他常见配置，保留有效标识，明确提示重复、字段缺失与不支持条目。

#### Scenario: 混合输入

- **WHEN** 用户预览含有效和无效条目的输入
- **THEN** 仅在确认后写入有效记录，预览或取消不改变原列表
