import { describe, expect, it } from 'vitest'
import type { DetailResult } from '@ouonnki/cms-core'
import { FavoriteWatchStatus, type CmsFavoriteItem } from '@/features/favorites/types/favorites'
import type { ViewingHistoryItem } from '@/shared/types'
import {
  availableEpisodes,
  continuedSeries,
  isFinished,
  nextAvailable,
  seriesHistory,
  watchingTargets,
} from './seriesProgress'

const source = { id: 'one', name: '源甲', url: 'https://a.example', isEnabled: true }
const item: ViewingHistoryItem = {
  recordType: 'cms',
  title: '在看',
  sourceCode: source.id,
  sourceName: source.name,
  vodId: '123',
  imageUrl: '',
  timestamp: 80,
  episodeIndex: 7,
  episodeName: '第八集',
  playbackPosition: 95,
  duration: 100,
}
const favorite: CmsFavoriteItem = {
  id: 'fav',
  sourceType: 'cms',
  addedAt: 1,
  updatedAt: 1,
  watchStatus: FavoriteWatchStatus.WATCHING,
  tags: [],
  media: {
    sourceCode: source.id,
    sourceName: source.name,
    vodId: '123',
    vodName: '在看',
    typeName: '连续剧',
  },
}
function detail(labels: string[]): DetailResult {
  return {
    success: true,
    episodes: labels.map((_, i) => `https://a.example/${i}.m3u8`),
    videoInfo: { title: '在看', episodes_names: labels },
  }
}

describe('按作品续看和更新判断', () => {
  it('按时间取每部作品最近有效进度，分季播放也只保留一张卡，原记录不变', () => {
    const tv = { ...item, recordType: 'tmdb' as const, tmdbMediaType: 'tv' as const, tmdbId: 66 }
    const rows = [
      { ...item, timestamp: 15, episodeIndex: 5 },
      { ...item, timestamp: 150, episodeIndex: 9, playbackPosition: 0 },
      item,
      { ...tv, tmdbSeasonNumber: 1, timestamp: 5 },
      { ...tv, tmdbSeasonNumber: 2, sourceCode: 'two', timestamp: 90 },
    ]
    const map = seriesHistory(rows, true, [source])
    expect(map.size).toBe(2)
    expect([...map.values()].map(group => group[0].timestamp)).toEqual([90, 80])
    expect(seriesHistory(rows, false, [source]).size).toBe(1)
    expect(rows).toHaveLength(5)
  })

  it('倒序、重复、预告不影响上架判断，下一集链接保留实际位置和名称', () => {
    const episodes = availableEpisodes(
      detail(['第十集', '第九集', '第8集', '第10集', '第11集预告', '花絮']),
    )
    expect(episodes.map(ep => ep.number)).toEqual([8, 9, 10])
    expect(nextAvailable(item, episodes)?.to).toBe(
      '/play/cms/one/123?ep=1&episodeName=' + encodeURIComponent('第九集'),
    )
    expect(nextAvailable({ ...item, episodeName: '09' }, episodes)).toBeUndefined()
    expect(isFinished({ ...item, playbackPosition: 94.99 })).toBe(false)
    expect(isFinished(item)).toBe(true)
  })

  it('同季缺集、跨季混排、标签不明、源已移除时都不推测下一集', () => {
    expect(nextAvailable(item, availableEpisodes(detail(['8', '10'])))).toBeUndefined()
    expect(availableEpisodes(detail(['S01E08', 'S02E09']))).toEqual([])
    expect(availableEpisodes(detail(['S01E08', 'S02E09']), 1).map(ep => ep.number)).toEqual([8])
    expect(continuedSeries([{ ...item, episodeName: '正片' }], [source])).toBeUndefined()
    expect(continuedSeries([item], [])).toBeUndefined()
    expect(continuedSeries([item], [{ ...source, isEnabled: false }])).toBeUndefined()
  })

  it('只检查在看剧，过滤电影和已看完的收藏', () => {
    const targets = watchingTargets(
      [
        favorite,
        { ...favorite, id: 'done', watchStatus: FavoriteWatchStatus.COMPLETED },
        { ...favorite, id: 'movie', media: { ...favorite.media, typeName: '电影' } },
      ],
      seriesHistory([item], false, [source]),
      [source],
      false,
    )
    expect([...targets.keys()]).toEqual(['fav'])
    expect(targets.get('fav')?.watched).toEqual(8)
  })
})
