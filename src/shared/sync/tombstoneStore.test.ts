import { beforeEach, describe, expect, it } from 'vitest'

import { useFavoritesStore } from '@/features/favorites/store/favoritesStore'
import type { TmdbFavoriteItem } from '@/features/favorites/types/favorites'
import { FavoriteWatchStatus } from '@/features/favorites/types/favorites'
import { useApiStore } from '@/shared/store/apiStore'
import { useSearchStore } from '@/shared/store/searchStore'
import { useSubscriptionStore } from '@/shared/store/subscriptionStore'
import { useViewingHistoryStore } from '@/shared/store/viewingHistoryStore'
import type { SearchHistoryItem, ViewingHistoryItem } from '@/shared/types'

import { TOMBSTONE_TTL_MS, useTombstoneStore } from './tombstoneStore'

function resetTombstones(): void {
  useTombstoneStore.setState({ tombstones: [] })
}

function recordedIds(): string[] {
  return useTombstoneStore.getState().tombstones.map(entry => entry.id)
}

function favorite(id: string): TmdbFavoriteItem {
  return {
    id,
    addedAt: 1,
    updatedAt: 2,
    sourceType: 'tmdb',
    watchStatus: FavoriteWatchStatus.NOT_WATCHED,
    tags: [],
    media: {
      id: 1,
      mediaType: 'movie',
      title: id,
      originalTitle: id,
      posterPath: null,
      backdropPath: null,
      releaseDate: '2026',
      voteAverage: 8,
    },
  }
}

function historyEntry(episodeIndex: number): ViewingHistoryItem {
  return {
    recordType: 'cms',
    title: 't',
    imageUrl: '',
    episodeIndex,
    sourceCode: 's',
    sourceName: 's',
    vodId: 'v',
    timestamp: 100,
    playbackPosition: 10,
    duration: 300,
  }
}

describe('tombstoneStore', () => {
  beforeEach(resetTombstones)

  it('records entries with dedupe by newer deletedAt', () => {
    const now = Date.now()
    useTombstoneStore.getState().recordTombstones([{ id: 'fav:a', deletedAt: now - 100 }])
    useTombstoneStore.getState().recordTombstones([
      { id: 'fav:a', deletedAt: now - 50 },
      { id: 'fav:b', deletedAt: now - 50 },
    ])
    const byId = new Map(useTombstoneStore.getState().tombstones.map(e => [e.id, e.deletedAt]))
    expect(byId.get('fav:a')).toBe(now - 50)
    expect(byId.get('fav:b')).toBe(now - 50)
  })

  it('prunes expired entries on record and via pruneExpired', () => {
    const now = Date.now()
    useTombstoneStore.getState().recordTombstones([
      { id: 'fav:fresh', deletedAt: now - 1000 },
      { id: 'fav:stale', deletedAt: now - TOMBSTONE_TTL_MS - 1000 },
    ])
    expect(recordedIds()).toEqual(['fav:fresh'])

    useTombstoneStore.setState({
      tombstones: [
        { id: 'fav:fresh', deletedAt: now - 1000 },
        { id: 'fav:stale', deletedAt: now - TOMBSTONE_TTL_MS - 1000 },
      ],
    })
    expect(useTombstoneStore.getState().pruneExpired()).toEqual([{ id: 'fav:fresh', deletedAt: now - 1000 }])
    expect(recordedIds()).toEqual(['fav:fresh'])
  })
})

/** 各集合删除动作在删除时记录墓碑（离线/未登录也生效，之后登录一并同步） */
describe('delete actions record tombstones', () => {
  beforeEach(resetTombstones)

  it('favoritesStore：removeFavorite 与 clearFavorites', () => {
    useFavoritesStore.setState({ favorites: [favorite('f1'), favorite('f2')] })
    useFavoritesStore.getState().removeFavorite('f1')
    expect(recordedIds()).toEqual(['fav:f1'])
    expect(useFavoritesStore.getState().favorites.map(f => f.id)).toEqual(['f2'])

    resetTombstones()
    useFavoritesStore.getState().clearFavorites()
    expect(recordedIds()).toEqual(['fav:f2'])
  })

  it('viewingHistoryStore：removeViewingHistoryItem（单条）与 removeViewingHistory（整季）', () => {
    const item1 = historyEntry(1)
    const item2 = historyEntry(2)
    useViewingHistoryStore.setState({ viewingHistory: [item1, item2] })

    useViewingHistoryStore.getState().removeViewingHistoryItem(item1)
    expect(recordedIds()).toEqual(['hist:cms::s::v::1'])
    expect(useViewingHistoryStore.getState().viewingHistory).toHaveLength(1)

    resetTombstones()
    useViewingHistoryStore.setState({ viewingHistory: [item1, item2] })
    useViewingHistoryStore.getState().removeViewingHistory(item2)
    expect(recordedIds().sort()).toEqual(['hist:cms::s::v::1', 'hist:cms::s::v::2'])
  })

  it('searchStore：removeSearchHistoryItem 按内容记墓碑', () => {
    const item: SearchHistoryItem = { id: 'q1', content: '关键词', createdAt: 1, updatedAt: 2 }
    useSearchStore.setState({ searchHistory: [item] })
    useSearchStore.getState().removeSearchHistoryItem('q1')
    expect(recordedIds()).toEqual(['search:关键词'])
  })

  it('apiStore：removeVideoAPI 与 removeSubscriptionSources（按前缀批量）', () => {
    useApiStore.setState({
      videoAPIs: [
        { id: 'src-1', name: 'a', url: 'https://a', isEnabled: true },
        { id: 'sub:s1:0', name: 'b', url: 'https://b', isEnabled: true },
        { id: 'sub:s1:1', name: 'c', url: 'https://c', isEnabled: true },
      ],
      sourcesVersion: 0,
    })
    useApiStore.getState().removeVideoAPI('src-1')
    expect(recordedIds()).toEqual(['src:src-1'])

    resetTombstones()
    useApiStore.getState().removeSubscriptionSources('s1')
    expect(recordedIds().sort()).toEqual(['src:sub:s1:0', 'src:sub:s1:1'])
  })

  it('subscriptionStore：removeSubscription 同时记录订阅与对应源', () => {
    useSubscriptionStore.setState({
      subscriptions: [
        {
          id: 's1',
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
      subscriptionsVersion: 0,
    })
    useApiStore.setState({
      videoAPIs: [{ id: 'sub:s1:0', name: 'b', url: 'https://b', isEnabled: true }],
      sourcesVersion: 0,
    })
    useSubscriptionStore.getState().removeSubscription('s1')
    expect(recordedIds().sort()).toEqual(['src:sub:s1:0', 'sub:s1'])
  })
})
