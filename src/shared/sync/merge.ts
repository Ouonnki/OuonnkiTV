/**
 * 同步合并纯函数：本地与服务端核心数据按“较新者胜出”合并。
 * 与 persistence-core 服务端校验共享 schemaVersion 语义，但客户端使用
 * 自有完整类型（服务端校验条目结构，客户端持有具体业务类型）。
 */

import type { FavoriteItem } from '@/features/favorites/types/favorites'
import { getHistoryItemKey } from '@/shared/lib/viewingHistory'
import type { SearchHistoryItem, ViewingHistoryItem } from '@/shared/types'
import type { VideoSource } from '@ouonnki/cms-core'
import type { VideoSourceSubscription } from '@/shared/types/subscription'
import { TOMBSTONE_TTL_MS } from './tombstoneStore'

export const SYNC_SCHEMA_VERSION = 1

/** 墓碑条目：`<scope>:<key>` + 删除时间 */
export interface SyncTombstone {
  id: string
  deletedAt: number
}

/** 兼容 Date/string/number 的条目时间戳（源 updatedAt JSON 往返后是 string） */
function toEpochMs(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const parsed = Date.parse(value)
    return Number.isNaN(parsed) ? undefined : parsed
  }
  if (value instanceof Date) return value.getTime()
  return undefined
}

/** 条目是否胜过墓碑：时间戳晚于删除时间（删除后重新添加有效） */
function survivesTombstone(itemTime: number | undefined, deletedAt: number): boolean {
  return itemTime !== undefined && itemTime > deletedAt
}

/** 墓碑并集：同 id 取较新删除时间；剪掉超过保留期的 */
export function mergeTombstones(local: SyncTombstone[] = [], server: SyncTombstone[] = []): SyncTombstone[] {
  const byId = new Map<string, number>()
  const now = Date.now()
  for (const entry of [...local, ...server]) {
    if (entry.deletedAt <= now - TOMBSTONE_TTL_MS) continue
    const existing = byId.get(entry.id)
    if (existing === undefined || entry.deletedAt > existing) {
      byId.set(entry.id, entry.deletedAt)
    }
  }
  return [...byId].map(([id, deletedAt]) => ({ id, deletedAt }))
}

/** 按墓碑过滤已合并的条目：输给墓碑的丢弃，胜出的保留（墓碑保留至 TTL 由剪枝处理） */
function filterTombstoned<T>(
  items: T[],
  tombstones: Map<string, number>,
  keyOf: (item: T) => string,
  timeOf: (item: T) => number | undefined,
): T[] {
  if (tombstones.size === 0) return items
  return items.filter(item => {
    const deletedAt = tombstones.get(keyOf(item))
    if (deletedAt === undefined) return true
    return survivesTombstone(timeOf(item), deletedAt)
  })
}

/** 设置快照：SettingState 持久化切片 + 变更计数 */
export interface SettingsSnapshot {
  settings: Record<string, unknown>
  settingsVersion: number
}

/** 全量同步 UserState：核心数据 + 设置/视频源/订阅（扩展字段 optional，与旧服务端兼容） */
export interface CoreUserState {
  schemaVersion: typeof SYNC_SCHEMA_VERSION
  revision: number
  updatedAt: string
  favorites: FavoriteItem[]
  viewingHistory: ViewingHistoryItem[]
  searchHistory: SearchHistoryItem[]
  settings?: Record<string, unknown>
  settingsVersion?: number
  adFilteringEnabled?: boolean
  videoSources?: VideoSource[]
  sourcesVersion?: number
  subscriptions?: VideoSourceSubscription[]
  subscriptionsVersion?: number
  tombstones?: SyncTombstone[]
}

/** 收藏按稳定 ID 合并，较新 updatedAt 胜出；本地顺序优先，服务端新条目追加 */
export function mergeFavorites(local: FavoriteItem[], server: FavoriteItem[]): FavoriteItem[] {
  const byId = new Map<string, FavoriteItem>()
  for (const item of local) byId.set(item.id, item)
  for (const item of server) {
    const existing = byId.get(item.id)
    if (!existing || item.updatedAt > existing.updatedAt) {
      byId.set(item.id, item)
    }
  }
  return [...byId.values()]
}

const historyChangedAt = (item: ViewingHistoryItem) => Math.max(item.timestamp, item.relinkedAt ?? 0)

/** 调整来源的时间独立于最后观看时间，迁移不会把旧剧排到首页最前。 */
export function mergeViewingHistory(local: ViewingHistoryItem[], server: ViewingHistoryItem[]): ViewingHistoryItem[] {
  const byKey = new Map<string, ViewingHistoryItem>()
  for (const item of local) byKey.set(getHistoryItemKey(item), item)
  for (const item of server) {
    const key = getHistoryItemKey(item)
    const existing = byKey.get(key)
    if (!existing || historyChangedAt(item) > historyChangedAt(existing)) {
      byKey.set(key, item)
    }
  }
  return [...byKey.values()]
}

/** 手动源保持并集合并。订阅清单以最后成功刷新的一方为准，防止旧客户端把下架的源带回来。 */
function mergeSources(
  local: CoreUserState,
  server: CoreUserState,
  tombstones: Map<string, number>,
) {
  const subscriptions = filterTombstoned(
    mergeById(
      local.subscriptions ?? [], server.subscriptions ?? [],
      local.subscriptionsVersion ?? 0, server.subscriptionsVersion ?? 0,
    ),
    tombstones, item => `sub:${item.id}`, item => item.restoredAt,
  )
  const active = new Set(subscriptions.map(s => s.id))
  const snapshots = new Map<string, { at: number; ids: Set<string> }>()
  for (const state of [local, server]) {
    const ids = new Set(state.videoSources?.map(s => s.id))
    for (const sub of state.subscriptions ?? []) {
      if (sub.sourceSnapshotAt && sub.sourceSnapshotAt >= (snapshots.get(sub.id)?.at ?? 0)) {
        snapshots.set(sub.id, { at: sub.sourceSnapshotAt, ids })
      }
    }
  }
  const videoSources = filterTombstoned(
    mergeById(
      local.videoSources ?? [], server.videoSources ?? [],
      local.sourcesVersion ?? 0, server.sourcesVersion ?? 0,
    ),
    tombstones, item => `src:${item.id}`, item => toEpochMs(item.updatedAt),
  ).filter(source => {
    if (!source.id.startsWith('sub:')) return true
    const subId = source.id.slice(4, source.id.lastIndexOf(':'))
    return active.has(subId) && (snapshots.get(subId)?.ids.has(source.id) ?? true)
  })
  return {
    videoSources,
    subscriptions: subscriptions.map(sub => {
      const snapshot = snapshots.get(sub.id)
      if (!snapshot) return sub
      return {
        ...sub,
        sourceSnapshotAt: snapshot.at,
        sourceCount: videoSources.filter(source => source.id.startsWith(`sub:${sub.id}:`)).length,
      }
    }),
  }
}

/** 搜索历史按查询串去重，较新记录胜出，按 updatedAt 倒序 */
export function mergeSearchHistory(
  local: SearchHistoryItem[],
  server: SearchHistoryItem[],
  maxCount = 20,
): SearchHistoryItem[] {
  const byContent = new Map<string, SearchHistoryItem>()
  for (const item of [...local, ...server]) {
    const existing = byContent.get(item.content)
    if (!existing || item.updatedAt > existing.updatedAt) {
      byContent.set(item.content, item)
    }
  }
  return [...byContent.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, maxCount)
}

/** 设置整体按版本计数决胜：计数高者胜；相等且内容不同取服务端保证幂等收敛；一侧缺失取另一侧 */
export function mergeSettings(
  local: SettingsSnapshot | undefined,
  server: SettingsSnapshot | undefined,
): SettingsSnapshot | undefined {
  if (!local) return server
  if (!server) return local
  if (local.settingsVersion > server.settingsVersion) return local
  return server
}

/** 视频/订阅类条目按 id 并集；同 id 内容不同时取版本计数较高一侧的条目 */
export function mergeById<T extends { id: string }>(
  local: T[],
  server: T[],
  localVersion: number,
  serverVersion: number,
): T[] {
  const byId = new Map<string, T>()
  for (const item of local) byId.set(item.id, item)
  for (const item of server) {
    const existing = byId.get(item.id)
    if (!existing) {
      byId.set(item.id, item)
      continue
    }
    if (JSON.stringify(existing) === JSON.stringify(item)) continue
    // 冲突条目：计数高的一侧对该条目有权威；相等时服务端胜（与设置语义一致）
    byId.set(item.id, serverVersion >= localVersion ? item : existing)
  }
  return [...byId.values()]
}

/** 整组数据合并；revision 取服务端（调用方负责后续上传拿新 revision） */
export function mergeUserState(
  local: CoreUserState,
  server: CoreUserState,
  maxSearchHistoryCount = 20,
): CoreUserState {
  const mergedSettings = mergeSettings(
    local.settings !== undefined ? { settings: local.settings, settingsVersion: local.settingsVersion ?? 0 } : undefined,
    server.settings !== undefined ? { settings: server.settings, settingsVersion: server.settingsVersion ?? 0 } : undefined,
  )
  const mergedTombstones = mergeTombstones(local.tombstones, server.tombstones)
  const tombstoneMap = new Map(mergedTombstones.map(entry => [entry.id, entry.deletedAt]))
  return {
    schemaVersion: SYNC_SCHEMA_VERSION,
    revision: server.revision,
    updatedAt: new Date().toISOString(),
    favorites: filterTombstoned(
      mergeFavorites(local.favorites, server.favorites),
      tombstoneMap,
      item => `fav:${item.id}`,
      item => item.updatedAt,
    ),
    viewingHistory: filterTombstoned(
      mergeViewingHistory(local.viewingHistory, server.viewingHistory),
      tombstoneMap,
      item => `hist:${getHistoryItemKey(item)}`,
      historyChangedAt,
    ),
    searchHistory: filterTombstoned(
      mergeSearchHistory(local.searchHistory, server.searchHistory, maxSearchHistoryCount),
      tombstoneMap,
      item => `search:${item.content}`,
      item => item.updatedAt,
    ),
    tombstones: mergedTombstones,
    settings: mergedSettings?.settings,
    settingsVersion: mergedSettings?.settingsVersion,
    // 广告过滤开关随 sourcesVersion 域决胜：计数高者胜，相等取服务端；一侧未同步过（undefined）取另一侧
    adFilteringEnabled:
      local.adFilteringEnabled === undefined
        ? server.adFilteringEnabled
        : server.adFilteringEnabled === undefined
          ? local.adFilteringEnabled
          : (local.sourcesVersion ?? 0) > (server.sourcesVersion ?? 0)
            ? local.adFilteringEnabled
            : server.adFilteringEnabled,
    ...mergeSources(local, server, tombstoneMap),
    sourcesVersion: Math.max(local.sourcesVersion ?? 0, server.sourcesVersion ?? 0),
    subscriptionsVersion: Math.max(local.subscriptionsVersion ?? 0, server.subscriptionsVersion ?? 0),
  }
}
