# Spec Delta

## Purpose

为 Docker 自托管与 Vercel 部署提供可选的服务端持久化：管理员登录后，收藏、观看历史/播放进度与搜索历史同步到服务端持久存储（Docker 为 `/data` 数据卷，Vercel 为 Upstash Redis），跨浏览器与跨设备可用；未配置或服务端不可用时，现有本地模式完整可用。

## ADDED Requirements

### Requirement: Vercel Serverless 部署支持

Vercel 部署 SHALL 以 Serverless Function 提供 `/api/storage-status`、`/api/auth/*` 与 `/api/sync` 全部持久化接口，接口协议与 Docker 部署一致。状态存储 SHALL 使用 Upstash Redis（REST API），登录限流 MUST 跨函数实例共享（Redis 计数）。`/api/proxy` 既有代理接口 MUST 不受影响。

#### Scenario: Vercel 已配置持久化
- **WHEN** Vercel 部署设置了 `ADMIN_PASSWORD_HASH`、`SESSION_SECRET` 与 Upstash Redis 环境变量
- **THEN** `/api/storage-status` 返回 `configured: true`、`available: true`、`driver: upstash-redis`，登录后同步行为与 Docker 一致

#### Scenario: Vercel 未配置
- **WHEN** Vercel 部署未设置持久化环境变量
- **THEN** `/api/storage-status` 返回 `configured: false`，前端保持本地模式，`/api/proxy` 与静态资源行为不变

#### Scenario: 限流跨实例生效
- **WHEN** 管理员登录连续失败次数达到上限，且请求落在不同函数实例
- **THEN** 任意实例上的后续登录请求均被限流拒绝，窗口滑出后自动恢复

## MODIFIED Requirements

### Requirement: 数据持久性与原子性

服务端状态 MUST 持久化在部署平台对应的持久存储中，写入 MUST 原子。Docker：`/data` 数据卷内先写临时文件再重命名，容器重建、更新或重启后数据保留。Vercel：Upstash Redis 单 key 存储，revision 比较与新值写入 MUST 在同一原子操作（Lua EVAL）内完成，函数实例冷启动或并发请求不产生丢更新。持久化数据 MUST 使用带 `schemaVersion` 的版本化格式。服务端检测到状态损坏时 MUST 拒绝覆盖写入并以 STORAGE_UNAVAILABLE 提示。

#### Scenario: 容器重建后数据保留
- **WHEN** 使用同一数据卷销毁并重建容器
- **THEN** 登录同一管理员后，收藏、历史和搜索历史与重建前一致

#### Scenario: 写入中断
- **WHEN** Docker 写入过程中进程中断
- **THEN** 数据卷中的状态文件要么是写入前的完整内容，要么是写入后的完整内容，不出现半写状态

#### Scenario: Vercel 并发写入不丢更新
- **WHEN** 两个设备同时基于同一 revision 提交写入
- **THEN** 仅一个请求成功，另一个返回 REVISION_CONFLICT 与服务端最新 revision，不出现双写覆盖

#### Scenario: 函数实例重建后数据保留
- **WHEN** Vercel 函数实例冷启动或重新部署
- **THEN** Upstash Redis 中的状态数据保留，登录同一管理员后同步继续
