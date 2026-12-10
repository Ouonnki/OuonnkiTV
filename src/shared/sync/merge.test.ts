import { describe, expect, it } from 'vitest'

import type { FavoriteItem, TmdbFavoriteItem } from '@/features/favorites/types/favorites'
import { FavoriteWatchStatus } from '@/features/favorites/types/favorites'
import type { SearchHistoryItem, ViewingHistoryItem } from '@/shared/types'

import { TOMBSTONE_TTL_MS } from './tombstoneStore'
import {
  type CoreUserState,
  SYNC_SCHEMA_VERSION,
  mergeFavorites,
  mergeById,
  mergeSearchHistory,
  mergeSettings,
  mergeTombstones,
  mergeUserState,
  mergeViewingHistory,
} from './merge'

function favorite(id: string, updatedAt: number, title = id): TmdbFavoriteItem {
  return {
    id,
    addedAt: updatedAt - 1,
    updatedAt,
    sourceType: 'tmdb',
    watchStatus: FavoriteWatchStatus.NOT_WATCHED,
    tags: [],
    media: {
      id: 1,
      mediaType: 'movie',
      title,
      originalTitle: title,
      posterPath: null,
      backdropPath: null,
      releaseDate: '2026',
      voteAverage: 8,
    },
  }
}

function history(item: {
  sourceCode: string
  vodId: string
  episodeIndex: number
  timestamp: number
  playbackPosition?: number
}): ViewingHistoryItem {
  return {
    recordType: 'cms',
    title: `title-${item.sourceCode}-${item.vodId}-${item.episodeIndex}`,
    imageUrl: '',
    episodeIndex: item.episodeIndex,
    sourceCode: item.sourceCode,
    sourceName: item.sourceCode,
    vodId: item.vodId,
    timestamp: item.timestamp,
    playbackPosition: item.playbackPosition ?? 0,
    duration: 300,
  }
}

function search(content: string, updatedAt: number): SearchHistoryItem {
  return { id: `q-${content}`, content, createdAt: updatedAt - 1, updatedAt }
}

describe('mergeFavorites', () => {
  it('unions both sides by stable id', () => {
    const local = [favorite('a', 100), favorite('b', 100)]
    const server = [favorite('c', 50), favorite('b', 100)]
    const merged = mergeFavorites(local, server)
    expect(merged.map(f => f.id).sort()).toEqual(['a', 'b', 'c'])
  })

  it('keeps the newer item on conflict', () => {
    const local = [favorite('a', 100, 'local-title')]
    const server = [favorite('a', 200, 'server-title')]
    const title = (merged: FavoriteItem[]) => {
      const first = merged[0]
      expect(first.sourceType).toBe('tmdb')
      return (first as TmdbFavoriteItem).media.title
    }
    expect(title(mergeFavorites(local, server))).toBe('server-title')
    expect(title(mergeFavorites(server, local))).toBe('server-title')
  })
})

describe('mergeViewingHistory', () => {
  it('keeps newer progress per stable key', () => {
    const local = [history({ sourceCode: 's', vodId: 'v', episodeIndex: 1, timestamp: 100, playbackPosition: 10 })]
    const server = [history({ sourceCode: 's', vodId: 'v', episodeIndex: 1, timestamp: 200, playbackPosition: 240 })]
    const merged = mergeViewingHistory(local, server)
    expect(merged).toHaveLength(1)
    expect(merged[0].playbackPosition).toBe(240)
  })

  it('merges distinct episodes as separate entries', () => {
    const local = [history({ sourceCode: 's', vodId: 'v', episodeIndex: 1, timestamp: 100 })]
    const server = [history({ sourceCode: 's', vodId: 'v', episodeIndex: 2, timestamp: 50 })]
    expect(mergeViewingHistory(local, server)).toHaveLength(2)
  })

  it('empty local clears to server? no: union semantics keep server records', () => {
    // 已知限制：无 Tombstone，清空方不传播删除
    const local: ViewingHistoryItem[] = []
    const server = [history({ sourceCode: 's', vodId: 'v', episodeIndex: 1, timestamp: 100 })]
    expect(mergeViewingHistory(local, server)).toHaveLength(1)
  })
})

describe('mergeSearchHistory', () => {
  it('dedupes by content and sorts newest first', () => {
    const local = [search('a', 100), search('b', 300)]
    const server = [search('a', 200), search('c', 50)]
    const merged = mergeSearchHistory(local, server)
    expect(merged.map(item => item.content)).toEqual(['b', 'a', 'c'])
    expect(merged.find(item => item.content === 'a')?.updatedAt).toBe(200)
  })

  it('caps the result length', () => {
    const items = Array.from({ length: 30 }, (_, i) => search(`q${i}`, i))
    expect(mergeSearchHistory(items, [], 20)).toHaveLength(20)
  })
})

describe('mergeUserState', () => {
  it('merges all collections and adopts server revision', () => {
    const local: CoreUserState = {
      schemaVersion: SYNC_SCHEMA_VERSION,
      revision: 2,
      updatedAt: '2026-12-10T00:00:00Z',
      favorites: [favorite('local', 100)],
      viewingHistory: [history({ sourceCode: 's', vodId: 'v1', episodeIndex: 1, timestamp: 100 })],
      searchHistory: [search('q', 100)],
    }
    const server = {
      ...local,
      revision: 5,
      favorites: [favorite('server', 100)],
      viewingHistory: [history({ sourceCode: 's', vodId: 'v2', episodeIndex: 1, timestamp: 100 })],
      searchHistory: [search('q2', 100)],
    }
    const merged = mergeUserState(local, server)
    expect(merged.revision).toBe(5)
    expect(merged.favorites.map(f => f.id).sort()).toEqual(['local', 'server'])
    expect(merged.viewingHistory).toHaveLength(2)
    expect(merged.searchHistory.map(item => item.content).sort()).toEqual(['q', 'q2'])
  })
})

describe('mergeSettings', () => {
  it('higher settingsVersion wins wholesale', () => {
    const local = { settings: { playback: { defaultVolume: 0.5 } }, settingsVersion: 6 }
    const server = { settings: { playback: { defaultVolume: 1 } }, settingsVersion: 3 }
    expect(mergeSettings(local, server)).toEqual(local)
    expect(mergeSettings(server, local)).toEqual(local)
  })

  it('equal versions prefer server (idempotent convergence)', () => {
    const local = { settings: { a: 1 }, settingsVersion: 2 }
    const server = { settings: { a: 2 }, settingsVersion: 2 }
    expect(mergeSettings(local, server)).toEqual(server)
  })

  it('missing side adopts the other side', () => {
    const local = { settings: { a: 1 }, settingsVersion: 2 }
    expect(mergeSettings(local, undefined)).toEqual(local)
    expect(mergeSettings(undefined, local)).toEqual(local)
    expect(mergeSettings(undefined, undefined)).toBeUndefined()
  })
})

describe('mergeById', () => {
  function source(id: string, name: string) {
    return { id, name, url: `https://${id}`, isEnabled: true }
  }

  it('unions items by id across sides', () => {
    const merged = mergeById([source('a', 'A')], [source('b', 'B')], 1, 1)
    expect(merged.map(s => s.id).sort()).toEqual(['a', 'b'])
  })

  it('conflicting same id resolves by higher version counter', () => {
    const localItem = source('a', 'local')
    const serverItem = source('a', 'server')
    expect(mergeById([localItem], [serverItem], 5, 2)).toEqual([localItem])
    expect(mergeById([localItem], [serverItem], 2, 5)).toEqual([serverItem])
    // 相等计数：服务端胜（与设置语义一致）
    expect(mergeById([localItem], [serverItem], 3, 3)).toEqual([serverItem])
  })
})

describe('mergeUserState extended scope', () => {
  it('merges settings, sources, subscriptions and ad filter flag', () => {
    const local: CoreUserState = {
      schemaVersion: SYNC_SCHEMA_VERSION,
      revision: 1,
      updatedAt: '2026-12-10T00:00:00Z',
      favorites: [],
      viewingHistory: [],
      searchHistory: [],
      settings: { playback: { defaultVolume: 0.5 }, network: { isProxyEnabled: false } },
      settingsVersion: 4,
      adFilteringEnabled: true,
      videoSources: [{ id: 'src-local', name: '本地源', url: 'https://l', isEnabled: true }],
      sourcesVersion: 2,
      subscriptions: [{ id: 'sub-1', name: '本地订阅', url: 'https://s', sourceCount: 0, lastRefreshedAt: null, lastRefreshSuccess: false, lastRefreshError: null, refreshInterval: 60, createdAt: new Date(0) }],
      subscriptionsVersion: 1,
    }
    const server: CoreUserState = {
      ...local,
      revision: 7,
      settings: { playback: { defaultVolume: 1 }, network: { isProxyEnabled: true } },
      settingsVersion: 2,
      adFilteringEnabled: false,
      videoSources: [{ id: 'src-server', name: '服务端源', url: 'https://s', isEnabled: false }],
      sourcesVersion: 1,
      subscriptions: [],
      subscriptionsVersion: 0,
    }
    const merged = mergeUserState(local, server)
    expect(merged.revision).toBe(7)
    // 设置本地计数高 → 整体本地
    expect(merged.settings).toEqual(local.settings)
    expect(merged.settingsVersion).toBe(4)
    // 源：并集；本地计数高 → 同 id 冲突取本地，ad 开关随 sourcesVersion 取本地
    expect(merged.videoSources?.map(s => s.id).sort()).toEqual(['src-local', 'src-server'])
    expect(merged.adFilteringEnabled).toBe(true)
    // 订阅并集保留本地条目
    expect(merged.subscriptions?.map(s => s.id)).toEqual(['sub-1'])
    expect(merged.subscriptionsVersion).toBe(1)
  })

  it('keeps local values when server lacks extended fields (legacy server state)', () => {
    const local: CoreUserState = {
      schemaVersion: SYNC_SCHEMA_VERSION,
      revision: 0,
      updatedAt: '2026-12-10T00:00:00Z',
      favorites: [],
      viewingHistory: [],
      searchHistory: [],
      settings: { playback: { defaultVolume: 0.5 } },
      settingsVersion: 3,
      adFilteringEnabled: false,
      videoSources: [{ id: 'src-1', name: '源', url: 'https://x', isEnabled: true }],
      sourcesVersion: 1,
      subscriptions: [],
      subscriptionsVersion: 0,
    }
    const server: CoreUserState = {
      schemaVersion: SYNC_SCHEMA_VERSION,
      revision: 2,
      updatedAt: '2026-12-10T00:00:00Z',
      favorites: [],
      viewingHistory: [],
      searchHistory: [],
    }
    const merged = mergeUserState(local, server)
    expect(merged.settings).toEqual(local.settings)
    expect(merged.adFilteringEnabled).toBe(false)
    expect(merged.videoSources).toEqual(local.videoSources)
  })
})

describe('mergeTombstones', () => {
  it('unions sides, keeping the newer deletedAt per id', () => {
    const now = Date.now()
    const local = [{ id: 'fav:a', deletedAt: now - 100 }, { id: 'fav:b', deletedAt: now - 100 }]
    const server = [{ id: 'fav:a', deletedAt: now - 50 }, { id: 'fav:c', deletedAt: now - 100 }]
    const merged = mergeTombstones(local, server)
    const byId = new Map(merged.map(entry => [entry.id, entry.deletedAt]))
    expect([...byId.keys()].sort()).toEqual(['fav:a', 'fav:b', 'fav:c'])
    expect(byId.get('fav:a')).toBe(now - 50)
  })

  it('prunes entries older than the TTL', () => {
    const now = Date.now()
    const fresh = { id: 'fav:fresh', deletedAt: now - 1000 }
    const stale = { id: 'fav:stale', deletedAt: now - TOMBSTONE_TTL_MS - 1000 }
    expect(mergeTombstones([fresh, stale], [])).toEqual([fresh])
  })
})

describe('mergeUserState tombstones', () => {
  function state(overrides: Partial<CoreUserState>): CoreUserState {
    return {
      schemaVersion: SYNC_SCHEMA_VERSION,
      revision: 1,
      updatedAt: '2026-12-10T00:00:00Z',
      favorites: [],
      viewingHistory: [],
      searchHistory: [],
      ...overrides,
    }
  }

  it('drops items that lose to a tombstone (cross-device delete propagates)', () => {
    const now = Date.now()
    const local = state({ tombstones: [{ id: 'fav:a', deletedAt: now - 1000 }] })
    const server = state({ revision: 3, favorites: [favorite('a', now - 2000), favorite('b', now - 2000)] })
    const merged = mergeUserState(local, server)
    expect(merged.favorites.map(f => f.id)).toEqual(['b'])
    expect(merged.tombstones).toEqual([{ id: 'fav:a', deletedAt: now - 1000 }])
  })

  it('keeps a re-added item whose timestamp is newer than the tombstone', () => {
    const now = Date.now()
    const local = state({ tombstones: [{ id: 'fav:a', deletedAt: now - 1000 }] })
    const server = state({ revision: 3, favorites: [favorite('a', now - 500)] })
    expect(mergeUserState(local, server).favorites.map(f => f.id)).toEqual(['a'])
  })

  it('ignores a TTL-expired tombstone and prunes it from the merged state', () => {
    const expired = Date.now() - TOMBSTONE_TTL_MS - 1000
    const local = state({ tombstones: [{ id: 'fav:a', deletedAt: expired }] })
    const server = state({ revision: 3, favorites: [favorite('a', Date.now() - 100)] })
    const merged = mergeUserState(local, server)
    expect(merged.favorites.map(f => f.id)).toEqual(['a'])
    expect(merged.tombstones).toEqual([])
  })

  it('filters history and search entries by their tombstone keys', () => {
    const now = Date.now()
    const item = history({ sourceCode: 's', vodId: 'v', episodeIndex: 1, timestamp: now - 2000 })
    const local = state({
      tombstones: [
        { id: 'hist:cms::s::v::1', deletedAt: now - 1000 },
        { id: 'search:旧词', deletedAt: now - 1000 },
      ],
    })
    const server = state({
      revision: 3,
      viewingHistory: [item],
      searchHistory: [search('旧词', now - 2000), search('新词', now - 2000)],
    })
    const merged = mergeUserState(local, server)
    expect(merged.viewingHistory).toHaveLength(0)
    expect(merged.searchHistory.map(entry => entry.content)).toEqual(['新词'])
  })

  it('filters sources by updatedAt and subscriptions unconditionally', () => {
    const now = Date.now()
    const local = state({
      tombstones: [
        { id: 'src:src-old', deletedAt: now - 1000 },
        { id: 'src:src-reseeded', deletedAt: now - 1000 },
        { id: 'sub:sub-1', deletedAt: now - 1000 },
      ],
    })
    const server = state({
      revision: 3,
      videoSources: [
        { id: 'src-old', name: '旧', url: 'https://o', isEnabled: true, updatedAt: new Date(now - 2000) },
        // env 重新播种：updatedAt 晚于删除时间，胜出墓碑
        { id: 'src-reseeded', name: '重播', url: 'https://r', isEnabled: true, updatedAt: new Date(now - 500) },
      ],
      subscriptions: [
        {
          id: 'sub-1',
          name: '订阅',
          url: 'https://s',
          sourceCount: 0,
          lastRefreshedAt: null,
          lastRefreshSuccess: false,
          lastRefreshError: null,
          refreshInterval: 60,
          createdAt: new Date(0),
        },
      ],
    })
    const merged = mergeUserState(local, server)
    expect(merged.videoSources?.map(s => s.id)).toEqual(['src-reseeded'])
    expect(merged.subscriptions).toEqual([])
  })
})
