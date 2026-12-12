import { afterEach, expect, it, vi } from 'vitest'
import type { DetailResult } from '@ouonnki/cms-core'
import { probeEpisode } from './episodeProbe'

function detail(episodes: number[], season = 1): DetailResult {
  return {
    success: true,
    episodes: episodes.map(n => `https://media.example/${n}.mp4`),
    videoInfo: { title: `剧 第${season}季`, episodes_names: episodes.map(n => `第${n}集`) },
  }
}

const current = {
  current: detail([1, 2, 3]),
  currentSourceCode: 'a',
  currentVodId: '101',
  selected: 1,
  season: 1,
  movie: false,
}
const option = {
  sourceCode: 'b',
  sourceName: '乙',
  bestVodId: '202',
  bestScore: 5,
  seasonHints: [],
}
const source = { id: 'b', name: '乙', isEnabled: true, url: 'https://b.example' }

afterEach(() => vi.unstubAllGlobals())

it('缺集、季数冲突和倒序均不读取候选媒体', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  const getDetail = vi
    .fn()
    .mockResolvedValueOnce(detail([1, 3]))
    .mockResolvedValueOnce(detail([1, 2, 3], 2))
    .mockResolvedValueOnce(detail([3, 2, 1]))
  for (let i = 0; i < 3; i++) {
    const result = await probeEpisode(
      current,
      option,
      source,
      { getDetail },
      new AbortController().signal,
    )
    expect(result.match).toBe('未确认同集')
    expect(result.elapsedMs).toBeUndefined()
  }
  expect(fetch).not.toHaveBeenCalled()
})

it('同集候选和单源均只检测当前集，原线路无需再次请求详情', async () => {
  const fetch = vi.fn().mockImplementation(
    async () =>
      new Response('mp4', {
        headers: { 'Content-Type': 'video/mp4' },
      }),
  )
  vi.stubGlobal('fetch', fetch)
  const getDetail = vi.fn().mockResolvedValue(detail([1, 2, 3]))
  const { signal } = new AbortController()
  const alternate = await probeEpisode(current, option, source, { getDetail }, signal)
  const active = await probeEpisode(
    current,
    { ...option, sourceCode: 'a', bestVodId: '101' },
    undefined,
    { getDetail },
    signal,
  )
  expect(active.match).toBe('当前集')
  expect(alternate.match).toBe('同集匹配')
  expect(getDetail).toHaveBeenCalledTimes(1)
  expect(fetch.mock.calls.map(call => call[0])).toEqual([
    'https://media.example/2.mp4',
    'https://media.example/2.mp4',
  ])
})
