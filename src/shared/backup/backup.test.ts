import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useFavoritesStore } from '@/features/favorites/store/favoritesStore'
import { useApiStore } from '@/shared/store/apiStore'
import { useSearchStore } from '@/shared/store/searchStore'
import { useSettingStore } from '@/shared/store/settingStore'
import { useSubscriptionStore } from '@/shared/store/subscriptionStore'
import { useViewingHistoryStore } from '@/shared/store/viewingHistoryStore'
import { useTombstoneStore } from '@/shared/sync/tombstoneStore'
import { mergeUserState, type CoreUserState } from '@/shared/sync/merge'
import { exportBackup, isPrivateUrl } from './export'
import { backupScopes, parseBackup, selectedScopes } from './schema'
import { planRestore } from './restore'

const source = { id: 'one', name: '源一', url: 'https://example.com/api', isEnabled: true }
const privateSource = { ...source, id: 'secret', url: 'https://example.com/?token=private' }
const first = {
  recordType: 'cms' as const,
  title: '影片甲',
  sourceCode: 'one',
  sourceName: source.name,
  vodId: '101',
  timestamp: 100,
  episodeIndex: 0,
  episodeName: '第 1 集',
  imageUrl: '',
  playbackPosition: 60,
  duration: 120,
}
const second = { ...first, title: '影片乙', vodId: '102', timestamp: 200 }
const search = { id: 'word', content: '影片', updatedAt: 22, createdAt: 21 }

function snapshot(): CoreUserState {
  return {
    schemaVersion: 1,
    revision: 1,
    updatedAt: '',
    videoSources: useApiStore.getState().videoAPIs,
    favorites: useFavoritesStore.getState().favorites,
    subscriptions: useSubscriptionStore.getState().subscriptions,
    viewingHistory: useViewingHistoryStore.getState().viewingHistory,
    searchHistory: useSearchStore.getState().searchHistory,
    tombstones: useTombstoneStore.getState().tombstones,
  }
}

beforeEach(() => {
  useSettingStore.getState().resetSettings()
  useSettingStore.getState().setSearchSettings({ suggestionSourceId: 'one' })
  useApiStore.setState({ videoAPIs: [source, privateSource] })
  useSubscriptionStore.setState({ subscriptions: [] })
  useFavoritesStore.setState({ favorites: [] })
  useFavoritesStore.getState().addCmsFavorite({
    vod_name: '影片甲',
    vod_id: first.vodId,
    source_code: first.sourceCode,
    source_name: first.sourceName,
  })
  useViewingHistoryStore.setState({ viewingHistory: [second, first] })
  useSearchStore.setState({ searchHistory: [search] })
  useTombstoneStore.getState().clearTombstones()
})

afterEach(() => vi.unstubAllGlobals())

describe('备份格式和敏感信息', () => {
  it('六类范围可以单独往返，缺省数据不导出', () => {
    for (const scope of backupScopes) {
      const data = parseBackup(JSON.parse(JSON.stringify(exportBackup([scope]))))
      expect(selectedScopes(data)).toEqual([scope])
    }
    expect(exportBackup(['settings']).settings?.search?.suggestionSourceId).toBe('one')
  })

  it('默认排除令牌、认证地址、敏感查询、请求头与私密图片', () => {
    useSettingStore.getState().setSystemSettings({ tmdbApiToken: 'private-system' })
    useSettingStore.getState().setNetworkSettings({ proxyUrl: 'https://user:private@host.test' })
    useApiStore.setState({
      videoAPIs: [
        source,
        privateSource,
        {
          ...source,
          id: 'headers',
          apiConfig: { search: { path: '/find', headers: { Authorization: 'private-header' } } },
        },
      ],
    })
    useViewingHistoryStore.setState({
      viewingHistory: [{ ...first, imageUrl: 'https://example.test/p.jpg?signature=private' }],
    })
    const backup = exportBackup(backupScopes)
    expect(backup.videoSources?.map(s => s.id)).toEqual(['one'])
    expect(backup.settings?.system?.tmdbApiToken).toBeUndefined()
    expect(JSON.stringify(backup)).not.toContain('private')
    expect(exportBackup(backupScopes, true).settings?.system?.tmdbApiToken).toBe('private-system')
    expect(isPrivateUrl('https://example.com/api?ac=videolist&wd=')).toBe(false)
  })

  it('识别旧配置并拒绝未知版本、不完整历史、非法视频源', () => {
    expect(() =>
      parseBackup({ settings: {}, videoSources: [], meta: { version: '3.0' } }),
    ).not.toThrow()
    expect(() => parseBackup({ settings: {}, videoSources: [] })).not.toThrow()
    expect(() => parseBackup({ settings: {}, meta: { version: '5.0' } })).toThrow()
    expect(() => parseBackup({ viewingHistory: [{ title: '坏数据' }] })).toThrow()
    expect(() => parseBackup({ videoSources: [{ name: '甲', url: 'file:///tmp' }] })).toThrow()
    expect(() => parseBackup({})).toThrow()
  })
})

describe('备份预览与恢复', () => {
  it('预览与取消不写入，重复合并保留较新记录，按稳定键去重', () => {
    const before = snapshot()
    const data = exportBackup(backupScopes)
    data.viewingHistory = [{ ...first, timestamp: 9, playbackPosition: 0 }]
    const plan = planRestore(data, backupScopes, 'merge')
    expect(plan.rows.find(row => row.scope === 'viewingHistory')).toMatchObject({
      conflicts: 1,
      removed: 0,
    })
    expect(snapshot()).toEqual(before)
    plan.apply()
    planRestore(data, backupScopes, 'merge').apply()
    expect(snapshot().favorites).toHaveLength(1)
    expect(snapshot().videoSources).toHaveLength(2)
    expect(snapshot().searchHistory).toEqual([search])
    expect(snapshot().viewingHistory).toEqual([second, first])
  })

  it('覆盖观看记录会同步删除并恢复进度，未选范围保持不变', () => {
    const before = snapshot()
    const data = parseBackup({
      favorites: [],
      searchHistory: [],
      videoSources: [],
      viewingHistory: [{ ...first, timestamp: 10, playbackPosition: 3 }],
    })
    const plan = planRestore(data, ['viewingHistory'], 'replace')
    expect(plan.rows).toEqual([expect.objectContaining({ conflicts: 1, removed: 1 })])
    plan.apply()
    const after = snapshot()
    expect(after.favorites).toBe(before.favorites)
    expect(after.searchHistory).toBe(before.searchHistory)
    expect(after.videoSources).toBe(before.videoSources)
    const merged = mergeUserState(before, after)
    expect(merged.viewingHistory).toHaveLength(1)
    expect(merged.viewingHistory[0]).toMatchObject({ playbackPosition: 3, timestamp: 10 })
  })

  it('旧版配置导入保留已有凭据、未选设置和现有秘密视频源', () => {
    useSettingStore.getState().setSystemSettings({ tmdbApiToken: 'private' })
    const oldUrl = useSettingStore.getState().system.tmdbApiBaseUrl
    const data = parseBackup({
      videoSources: [],
      settings: {
        playback: { defaultVolume: 0.45, adFilteringEnabled: false },
        system: { tmdbApiToken: 'wrong', tmdbApiBaseUrl: 'https://other.example' },
      },
    })
    planRestore(data, backupScopes, 'replace').apply()
    expect(useSettingStore.getState().system).toMatchObject({
      tmdbApiToken: 'private',
      tmdbApiBaseUrl: oldUrl,
    })
    expect(useSettingStore.getState().playback.defaultVolume).toBe(0.45)
    expect(useApiStore.getState().adFilteringEnabled).toBe(false)
    expect(snapshot().videoSources).toEqual([privateSource])
  })

  it('覆盖空列表时同步删除，显式恢复同一订阅后不会再次被旧墓碑过滤', async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => [source] })
    vi.stubGlobal('fetch', fetch)
    await useSubscriptionStore
      .getState()
      .replaceSubscriptions([{ id: 'feed', url: 'https://example.test/feed' }])
    const data = exportBackup(['subscriptions'])
    const before = snapshot()
    planRestore(
      parseBackup({ subscriptions: [], favorites: [], searchHistory: [] }),
      backupScopes,
      'replace',
    ).apply()
    const deleted = snapshot()
    const merged = mergeUserState(deleted, before)
    expect(merged.subscriptions).toEqual([])
    expect(merged.favorites).toEqual([])
    expect(merged.searchHistory).toEqual([])
    expect(merged.videoSources?.some(s => s.id.startsWith('sub:feed:'))).toBe(false)
    planRestore(data, backupScopes, 'merge').apply()
    await vi.waitFor(() => expect(snapshot().subscriptions?.[0].lastRefreshSuccess).toBe(true))
    planRestore(data, backupScopes, 'merge').apply()
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(mergeUserState(deleted, snapshot()).subscriptions?.map(s => s.id)).toEqual(['feed'])
    expect(
      mergeUserState(deleted, snapshot()).videoSources?.some(s => s.id.startsWith('sub:feed:')),
    ).toBe(true)
  })

  it('预览后数据变化时不允许旧的覆盖操作', () => {
    const plan = planRestore(parseBackup({ favorites: [] }), backupScopes, 'replace')
    useFavoritesStore
      .getState()
      .addCmsFavorite({ vod_id: '201', vod_name: '新收藏', source_code: 'one' })
    expect(plan.apply).toThrow('重新预览')
    expect(snapshot().favorites).toHaveLength(2)
  })

  it('批量写入中途超出配额时回滚已写入的范围', () => {
    const before = snapshot()
    const original = Storage.prototype.setItem
    let failed = false
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (!failed && key === 'ouonnki-tv-search-store') {
        failed = true
        throw new Error('超出配额')
      }
      original.call(this, key, value)
    })
    const plan = planRestore(
      parseBackup({ favorites: [], viewingHistory: [], searchHistory: [] }),
      backupScopes,
      'replace',
    )
    expect(plan.apply).toThrow('已保留原数据')
    expect(snapshot()).toEqual(before)
  })
})
