import { useCallback, useEffect, useMemo } from 'react'
import { create } from 'zustand'
import { createConcurrencyLimiter, type CmsClient } from '@ouonnki/cms-core'
import { useFavoritesStore } from '@/features/favorites/store/favoritesStore'
import { FavoriteWatchStatus } from '@/features/favorites/types/favorites'
import { useCmsClient } from '@/shared/hooks/useCmsCore'
import { getTmdbClient } from '@/shared/lib/tmdb'
import { useApiStore } from '@/shared/store/apiStore'
import { useSettingStore } from '@/shared/store/settingStore'
import { useViewingHistoryStore } from '@/shared/store/viewingHistoryStore'
import {
  availableEpisodes,
  seriesHistory,
  watchingTargets,
  type ListedEpisode,
  type SeriesTarget,
} from '../utils/seriesProgress'

export interface SeriesUpdate {
  checkedAt: number
  loading: boolean
  episodes?: ListedEpisode[]
  failed?: boolean
  scheduled?: string
  scheduleFailed?: boolean
}

// 只保留本次使用期间的集号与播期，不存地址，不参与账户同步。
export const useSeriesUpdates = create<{ updates: Record<string, SeriesUpdate> }>(() => ({
  updates: {},
}))
const checkInterval = 15 * 60 * 1000
const limit = createConcurrencyLimiter(3)

function save(key: string, value: SeriesUpdate) {
  useSeriesUpdates.setState(state => ({ updates: { ...state.updates, [key]: value } }))
}

async function schedule(tmdbId: number) {
  const language = useSettingStore.getState().system.tmdbLanguage
  const detail = await getTmdbClient().tvShows.details(tmdbId, [], language)
  const next = detail.next_episode_to_air
  if (next?.air_date) return `${next.air_date} · S${next.season_number}E${next.episode_number}`
}

/** 同一来源和剧季的在看检查与续看提示共享请求，手动刷新也不会堆叠在途请求。 */
export function checkSeries(
  client: Pick<CmsClient, 'getDetail'>,
  target: SeriesTarget,
  favoriteId?: string,
  force = false,
) {
  const { source, vodId, tmdbId, key, season } = target
  const previous = useSeriesUpdates.getState().updates[key]
  if (previous?.loading || (!force && previous && Date.now() - previous.checkedAt < checkInterval))
    return
  const pending: SeriesUpdate = { ...previous, loading: true, checkedAt: Date.now() }
  save(key, pending)
  return limit(async () => {
    const { playback, system } = useSettingStore.getState()
    const showHistory = playback.isViewingHistoryVisible && playback.isViewingHistoryEnabled
    const subscribed =
      favoriteId &&
      useFavoritesStore
        .getState()
        .favorites.some(
          item => item.id === favoriteId && item.watchStatus === FavoriteWatchStatus.WATCHING,
        )
    if (
      (favoriteId && !subscribed) ||
      (!favoriteId && !showHistory) ||
      (!force && document.visibilityState !== 'visible')
    ) {
      save(key, { ...previous, checkedAt: 0, loading: false })
      return
    }
    const enabled =
      source?.isEnabled &&
      useApiStore
        .getState()
        .videoAPIs.some(item => item.id === source.id && item.url === source.url && item.isEnabled)
    const shouldLoad = enabled && (!tmdbId || (system.tmdbEnabled && showHistory))
    const [detail, calendar] = await Promise.allSettled([
      shouldLoad && vodId && source ? client.getDetail(vodId, source) : undefined,
      tmdbId && system.tmdbEnabled && subscribed ? schedule(tmdbId) : undefined,
    ])
    if (useSeriesUpdates.getState().updates[key] !== pending) return
    const next: SeriesUpdate = { ...pending, loading: false, failed: false, scheduleFailed: false }
    if (shouldLoad && vodId) {
      if (detail.status === 'fulfilled' && detail.value?.success) {
        next.episodes = availableEpisodes(detail.value, season)
      } else {
        next.failed = true
      }
    }
    if (calendar.status === 'fulfilled') next.scheduled = calendar.value
    else next.scheduleFailed = true
    save(key, next)
  })
}

export function useSeriesHistory() {
  const history = useViewingHistoryStore(state => state.viewingHistory)
  const sources = useApiStore(state => state.videoAPIs)
  const tmdb = useSettingStore(state => state.system.tmdbEnabled)
  const visible = useSettingStore(
    state => state.playback.isViewingHistoryVisible && state.playback.isViewingHistoryEnabled,
  )
  const groups = useMemo(
    () => seriesHistory(visible ? history : [], tmdb, sources),
    [history, sources, visible, tmdb],
  )
  return { groups, sources, tmdb, visible }
}

export function useWatching() {
  const client = useCmsClient()
  const { groups, sources, tmdb, visible } = useSeriesHistory()
  const favorites = useFavoritesStore(state => state.favorites)
  const targets = useMemo(
    () => watchingTargets(favorites, groups, sources, tmdb),
    [favorites, groups, sources, tmdb],
  )
  const refresh = useCallback(
    (force = false) => {
      for (const [id, target] of targets) void checkSeries(client, target, id, force)
    },
    [targets, client],
  )
  return { targets, refresh, groups, sources, visible, client }
}

export function SeriesUpdateTracker() {
  const { refresh } = useWatching()
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    onVisible()
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [refresh])
  return null
}
