import { accountKey } from '@/shared/lib/household'
import type { VideoSource } from '@ouonnki/cms-core'
import { generateCmsFavoriteId, useFavoritesStore } from '@/features/favorites/store/favoritesStore'
import type { CmsFavoriteItem } from '@/features/favorites/types/favorites'
import { useApiStore } from '@/shared/store/apiStore'
import { useViewingHistoryStore } from '@/shared/store/viewingHistoryStore'
import {
  favoriteTombstoneId,
  historyTombstoneId,
  recordTombstones,
  useTombstoneStore,
} from '@/shared/sync/tombstoneStore'
import type { ViewingHistoryItem } from '@/shared/types'
import { isLegacySourceCode, resolvePlaybackSource } from './subscriptionSources'
import { getHistoryItemKey } from './viewingHistory'
import { updateLocalData } from './localDataUpdate'

interface SourceRef {
  sourceCode: string
  sourceName: string
}

export interface SourceLinkGroup extends SourceRef {
  key: string
  suggestedId?: string
  favorites: CmsFavoriteItem[]
  history: ViewingHistoryItem[]
}

/** 同一旧位置可能先后对应多个源，必须按历史快照中的名称再次区分。 */
export function previewSourceLinks(
  sources: VideoSource[],
  favorites: ReturnType<typeof useFavoritesStore.getState>['favorites'],
  history: ViewingHistoryItem[],
): SourceLinkGroup[] {
  const groups = new Map<string, SourceLinkGroup>()
  const groupFor = ({ sourceCode, sourceName }: SourceRef) => {
    if (!sourceCode.startsWith('sub:')) return
    const key = JSON.stringify([sourceCode, sourceName])
    if (groups.has(key)) return groups.get(key)
    const match = resolvePlaybackSource(sources, sourceCode, sourceName)
    if (match?.id === sourceCode) return
    const group: SourceLinkGroup = {
      key,
      sourceCode,
      sourceName,
      suggestedId: sourceName ? match?.id : undefined,
      favorites: [],
      history: [],
    }
    groups.set(key, group)
    return group
  }
  for (const item of favorites) {
    if (item.sourceType === 'cms') groupFor(item.media)?.favorites.push(item)
  }
  for (const item of history) groupFor(item)?.history.push(item)
  return [...groups.values()]
}

// 副本只含本次受影响的记录，不存源地址、访问凭据和无关记录。
interface SourceLinkBackup {
  createdAt: number
  favorites: { original: CmsFavoriteItem; linkedId: string }[]
  history: { original: ViewingHistoryItem; linkedId: string }[]
}

const backupKey = accountKey('ouonnki-tv-source-link-backups')

function readBackups(): SourceLinkBackup[] {
  const backups = JSON.parse(localStorage.getItem(backupKey) || '[]')
  if (!Array.isArray(backups)) throw new Error('无法读取迁移副本')
  return backups
}

export function latestSourceLinkBackup(): SourceLinkBackup | undefined {
  try {
    return readBackups().at(-1)
  } catch {
    return undefined
  }
}

/** 同步以条目键合并，变更时也要删除旧键，避免其他设备把旧关联带回来。 */
function applyLinks(backup: SourceLinkBackup, restore: boolean): void {
  const favorites = [...useFavoritesStore.getState().favorites]
  const history = [...useViewingHistoryStore.getState().viewingHistory]
  const now = Date.now()
  const deleted = new Map(useTombstoneStore.getState().tombstones.map(t => [t.id, t.deletedAt]))
  const linkedAt = (id: string) => Math.max(now, (deleted.get(id) ?? 0) + 1)
  const removed: string[] = []
  const ref = (original: SourceRef, linkedId: string) => {
    if (restore) return { sourceName: original.sourceName, sourceCode: original.sourceCode }
    const target = useApiStore.getState().videoAPIs.find(item => item.id === linkedId)
    if (!target || isLegacySourceCode(target.id)) throw new Error('目标视频源已变化，请重新选择')
    return { sourceName: target.name, sourceCode: target.id }
  }
  const changed = '记录已变化，请重新预览。为避免覆盖，未修改任何记录。'
  for (const { original, linkedId } of backup.favorites) {
    const from = restore ? generateCmsFavoriteId(original.media.vodId, linkedId) : original.id
    const index = favorites.findIndex(item => item.id === from)
    const item = favorites[index]
    if (!item || item.sourceType !== 'cms' || (!restore && item !== original))
      throw new Error(changed)
    const media = { ...item.media, ...ref(original.media, linkedId) }
    const id = restore ? original.id : generateCmsFavoriteId(media.vodId, media.sourceCode)
    if (favorites.some(other => other.id === id))
      throw new Error('目标源已有相同收藏，请先处理重复记录')
    favorites[index] = { ...item, id, media, updatedAt: linkedAt(favoriteTombstoneId(id)) }
    removed.push(favoriteTombstoneId(from))
  }
  for (const { original, linkedId } of backup.history) {
    const sourceCode = restore ? linkedId : original.sourceCode
    const from = getHistoryItemKey({ ...original, sourceCode })
    const index = history.findIndex(item => getHistoryItemKey(item) === from)
    const item = history[index]
    if (
      !item ||
      item.sourceCode !== sourceCode ||
      item.vodId !== original.vodId ||
      (!restore && item !== original)
    )
      throw new Error(changed)
    const next = { ...item, ...ref(original, linkedId) }
    const to = getHistoryItemKey(next)
    if (from !== to) {
      if (history.some(other => getHistoryItemKey(other) === to)) {
        throw new Error('目标源已有相同观看记录，请先处理重复记录')
      }
      removed.push(historyTombstoneId(from))
    }
    history[index] = {
      ...next,
      relinkedAt: Math.max(linkedAt(historyTombstoneId(to)), (item.relinkedAt ?? 0) + 1),
    }
  }
  const backups = readBackups()
  if (restore) {
    if (JSON.stringify(backups.at(-1)) !== JSON.stringify(backup)) throw new Error(changed)
  } else {
    // 写副本失败（如空间不足）时必须保留全部原记录。
    localStorage.setItem(backupKey, JSON.stringify([...backups, backup]))
  }
  updateLocalData(
    () => {
      useFavoritesStore.setState({ favorites, selectedIds: new Set() })
      useFavoritesStore.getState()._applyFilters()
      useViewingHistoryStore.setState({ viewingHistory: history })
      recordTombstones(removed.map(id => ({ id, deletedAt: now })))
      if (restore) localStorage.setItem(backupKey, JSON.stringify(backups.slice(0, -1)))
    },
    () => localStorage.setItem(backupKey, JSON.stringify(backups)),
  )
}

export function linkSources(groups: SourceLinkGroup[], choices: Record<string, string>): void {
  const backup: SourceLinkBackup = { createdAt: Date.now(), favorites: [], history: [] }
  for (const group of groups) {
    const linkedId = choices[group.key] ?? group.suggestedId
    if (!linkedId) continue
    backup.favorites.push(...group.favorites.map(original => ({ original, linkedId })))
    backup.history.push(...group.history.map(original => ({ original, linkedId })))
  }
  if (!backup.favorites.length && !backup.history.length)
    throw new Error('请选择要重新关联的视频源')
  applyLinks(backup, false)
}

export function restoreSourceLinks(backup: SourceLinkBackup): void {
  applyLinks(backup, true)
}
