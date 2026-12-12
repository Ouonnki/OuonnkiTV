import { beforeEach, describe, expect, it, vi } from 'vitest'
import { generateCmsFavoriteId, useFavoritesStore } from '@/features/favorites/store/favoritesStore'
import { useApiStore } from '@/shared/store/apiStore'
import { useViewingHistoryStore } from '@/shared/store/viewingHistoryStore'
import { mergeUserState, type CoreUserState } from '@/shared/sync/merge'
import { useTombstoneStore } from '@/shared/sync/tombstoneStore'
import {
  latestSourceLinkBackup,
  linkSources,
  previewSourceLinks,
  restoreSourceLinks,
} from './sourceLinks'
import { buildSubscriptionSources } from './subscriptionSources'

const original = { id: 'sub:feed:0', name: '甲', url: 'https://a.test', isEnabled: true }
const [target] = buildSubscriptionSources('feed', [{ ...original, id: 'fixed' }], [original], {
  defaultTimeout: 1000,
  defaultRetry: 0,
})
const favorite = {
  vod_id: '111',
  vod_name: '电影',
  source_code: original.id,
  source_name: original.name,
}
const baseHistory = {
  recordType: 'cms' as const,
  title: '电影',
  sourceCode: original.id,
  sourceName: original.name,
  vodId: '111',
  imageUrl: '',
  episodeIndex: 2,
  timestamp: 500,
  playbackPosition: 47,
  duration: 60,
}
function snapshot(): CoreUserState {
  return {
    schemaVersion: 1,
    revision: 1,
    updatedAt: '',
    favorites: useFavoritesStore.getState().favorites,
    viewingHistory: useViewingHistoryStore.getState().viewingHistory,
    searchHistory: [],
    tombstones: useTombstoneStore.getState().tombstones,
  }
}
const preview = () =>
  previewSourceLinks(
    useApiStore.getState().videoAPIs,
    snapshot().favorites,
    snapshot().viewingHistory,
  )

beforeEach(() => {
  localStorage.clear()
  useTombstoneStore.getState().clearTombstones()
  useApiStore.setState({ videoAPIs: [target] })
  useFavoritesStore.setState({ favorites: [] })
  useFavoritesStore.getState().addCmsFavorite(favorite)
  useViewingHistoryStore.setState({
    viewingHistory: [
      baseHistory,
      { ...baseHistory, recordType: 'tmdb', tmdbMediaType: 'tv', tmdbId: 100, tmdbSeasonNumber: 1 },
    ],
  })
})

describe('视频源关联', () => {
  it('预览不修改记录，迁移后保留原进度，恢复副本不丢失之后添加的记录', () => {
    const before = snapshot()
    const groups = preview()
    expect(groups).toHaveLength(1)
    expect(groups[0].suggestedId).toBe(target.id)
    expect(snapshot()).toEqual(before)
    expect(latestSourceLinkBackup()).toBeUndefined()
    linkSources(groups, {})
    const after = snapshot()
    expect(after.favorites[0].id).toBe(generateCmsFavoriteId('111', target.id))
    expect(after.viewingHistory).toHaveLength(2)
    expect(after.viewingHistory[0]).toMatchObject({
      sourceCode: target.id,
      timestamp: 500,
      playbackPosition: 47,
    })
    expect(after.tombstones?.map(t => t.id)).toEqual([
      `fav:${before.favorites[0].id}`,
      'hist:cms::sub:feed:0::111::2',
    ])
    const merged = mergeUserState(before, after)
    expect(merged.favorites).toHaveLength(1)
    expect(merged.viewingHistory.map(h => h.sourceCode)).toEqual([target.id, target.id])
    expect(preview()).toHaveLength(0)
    useFavoritesStore
      .getState()
      .addCmsFavorite({ ...favorite, vod_id: 'other', source_code: 'manual' })
    const backup = latestSourceLinkBackup()!
    expect(backup.favorites[0].original).toEqual(before.favorites[0])
    restoreSourceLinks(backup)
    const reverted = mergeUserState(after, snapshot())
    expect(reverted.favorites).toHaveLength(2)
    expect(reverted.favorites.map(item => item.id)).toContain(before.favorites[0].id)
    expect(reverted.viewingHistory.map(h => h.sourceCode)).toEqual([original.id, original.id])
    expect(latestSourceLinkBackup()).toBeUndefined()
  })

  it('已错位记录不自动匹配，用户可明确选择新源', () => {
    const replacement = { ...target, id: 'manual', name: '乙', legacySourceCode: undefined }
    useApiStore.setState({ videoAPIs: [{ ...original, name: '丙' }, replacement] })
    const groups = preview()
    expect(groups[0].suggestedId).toBeUndefined()
    expect(() => linkSources(groups, {})).toThrow('请选择')
    linkSources(groups, { [groups[0].key]: replacement.id })
    expect(snapshot().favorites[0].media).toMatchObject({ sourceCode: 'manual', sourceName: '乙' })
  })

  it('重复记录产生冲突时不覆盖任何数据', () => {
    useFavoritesStore.getState().addCmsFavorite({ ...favorite, source_code: target.id })
    const before = snapshot()
    expect(() => linkSources(preview(), {})).toThrow('已有相同收藏')
    expect(snapshot()).toEqual(before)
    expect(latestSourceLinkBackup()).toBeUndefined()
  })

  it('写入副本失败时不修改记录和墓碑', () => {
    const before = snapshot()
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('空间不足')
    })
    expect(() => linkSources(preview(), {})).toThrow('空间不足')
    expect(snapshot()).toEqual(before)
  })
})
