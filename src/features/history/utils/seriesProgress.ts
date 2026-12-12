import type { DetailResult, VideoSource } from '@ouonnki/cms-core'
import { FavoriteWatchStatus, type FavoriteItem } from '@/features/favorites/types/favorites'
import { detailSeason, episodeNames, numberFromLabel } from '@/features/player/lib/episodeSwitch'
import { extractSeasonHints } from '@/shared/lib/episodeNumbers'
import { resolvePlaybackSource } from '@/shared/lib/subscriptionSources'
import { buildHistoryPlayPath, getHistorySeriesKey } from '@/shared/lib/viewingHistory'
import type { ViewingHistoryItem } from '@/shared/types'

export interface ListedEpisode {
  number: number
  name: string
  index: number
  ambiguous?: boolean
}

export interface SeriesTarget {
  key: string
  tmdbId?: number
  source?: VideoSource
  vodId?: string
  season?: number
  watched?: number
}

export const isFinished = (entry: ViewingHistoryItem) =>
  entry.duration > 0 && entry.playbackPosition >= entry.duration * 0.95

function watchedNumber(item: ViewingHistoryItem) {
  return item.episodeName ? numberFromLabel(item.episodeName) : item.episodeIndex + 1
}

function recordedSeason(item: ViewingHistoryItem) {
  return item.tmdbSeasonNumber ?? extractSeasonHints([item.episodeName, item.title].join(' '))[0]
}

/** 历史保留每集。首页单独按作品取最近有进度的记录，合并同步后也不依赖数组顺序。 */
export function seriesHistory(
  history: ViewingHistoryItem[],
  tmdbEnabled: boolean,
  sources: VideoSource[],
) {
  const groups = new Map<string, ViewingHistoryItem[]>()
  for (const item of [...history].sort((a, b) => b.timestamp - a.timestamp)) {
    if (item.recordType === 'tmdb' && !tmdbEnabled) continue
    if (
      !item.sourceCode ||
      !item.vodId ||
      !Number.isFinite(item.timestamp) ||
      !Number.isFinite(item.duration) ||
      !Number.isFinite(item.playbackPosition) ||
      item.duration <= 0 ||
      item.playbackPosition <= 0 ||
      !Number.isInteger(item.episodeIndex) ||
      item.episodeIndex < 0
    )
      continue
    const source = resolvePlaybackSource(sources, item.sourceCode, item.sourceName)
    const key = getHistorySeriesKey(source ? { ...item, sourceCode: source.id } : item)
    const group = groups.get(key) ?? []
    group.push(item)
    groups.set(key, group)
  }
  return groups
}

function targetFor(
  source: VideoSource | undefined,
  vodId: string | undefined,
  tmdbId: number | undefined,
  records: ViewingHistoryItem[],
): SeriesTarget {
  const season = records.length ? recordedSeason(records[0]) : undefined
  const watched = records.reduce(
    (highest, item) =>
      isFinished(item) && recordedSeason(item) === season
        ? Math.max(highest, watchedNumber(item) ?? 0)
        : highest,
    0,
  )
  return {
    key: JSON.stringify([source?.id, source?.updatedAt, vodId, season, tmdbId]),
    source,
    vodId,
    tmdbId,
    season,
    watched: watched || undefined,
  }
}

export function continuedSeries(records: ViewingHistoryItem[], sources: VideoSource[]) {
  const [item] = records
  if (!item || !isFinished(item) || item.tmdbMediaType === 'movie' || !watchedNumber(item)) return
  const source = resolvePlaybackSource(sources, item.sourceCode, item.sourceName)
  if (!source?.isEnabled) return
  return targetFor(source, item.vodId, item.tmdbId, records)
}

/** 只跟踪明确标为“正在看”的剧集，TMDB 片源取自最近一次播放。 */
export function watchingTargets(
  favorites: FavoriteItem[],
  groups: Map<string, ViewingHistoryItem[]>,
  sources: VideoSource[],
  tmdbEnabled: boolean,
) {
  const targets = new Map<string, SeriesTarget>()
  for (const item of favorites) {
    if (item.watchStatus !== FavoriteWatchStatus.WATCHING) continue
    if (item.sourceType === 'tmdb') {
      if (!tmdbEnabled || item.media.mediaType !== 'tv') continue
      const records = groups.get(`tmdb::tv::${item.media.id}`) ?? []
      const [latest] = records
      const source = latest && resolvePlaybackSource(sources, latest.sourceCode, latest.sourceName)
      targets.set(item.id, targetFor(source, latest?.vodId, item.media.id, records))
    } else {
      const media = item.media
      if (/电影|预告|解说|花絮|movie/i.test(media.typeName ?? '')) continue
      const source = resolvePlaybackSource(sources, media.sourceCode, media.sourceName)
      const records = groups.get(`cms::${source?.id ?? media.sourceCode}::${media.vodId}`) ?? []
      targets.set(item.id, targetFor(source, media.vodId, undefined, records))
    }
  }
  return targets
}

/** 只认当前源有地址且集号明确的正片。重复条目参与计数一次，不自动选中歧义地址。 */
export function availableEpisodes(detail: DetailResult, season?: number): ListedEpisode[] {
  if (!detail.success || !detail.episodes.length) return []
  const unique = new Map<number, ListedEpisode>()
  const seasons = new Set<number>()
  episodeNames(detail).forEach((name, index) => {
    const number = numberFromLabel(name)
    if (!number || !detail.episodes[index]) return
    const hint = detailSeason(detail, index)
    if (hint !== undefined) seasons.add(hint)
    if (season && hint && season !== hint) return
    const previous = unique.get(number)
    if (previous) previous.ambiguous = true
    else unique.set(number, { number, name, index })
  })
  if (!season && seasons.size > 1) return []
  return [...unique.values()].sort((a, b) => a.number - b.number)
}

export function nextAvailable(item: ViewingHistoryItem, episodes: ListedEpisode[]) {
  const current = watchedNumber(item)
  if (!current || !isFinished(item) || !episodes.some(ep => ep.number === current)) return
  const next = episodes.find(ep => ep.number === current + 1)
  if (!next || next.ambiguous) return
  return {
    name: next.name,
    to: buildHistoryPlayPath({ ...item, episodeName: next.name, episodeIndex: next.index }),
  }
}
