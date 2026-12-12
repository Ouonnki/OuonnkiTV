import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { CmsClient, SearchResult } from '@ouonnki/cms-core'
import { useApiStore } from '@/shared/store/apiStore'
import { useSettingStore } from '@/shared/store/settingStore'
import { useSearchStore } from '@/shared/store/searchStore'
import { useSearchSuggestions } from './useSearchSuggestions'
import { useSearchHistory } from './useSearchHistory'

const cms = { search: vi.fn<CmsClient['search']>() }
vi.mock('./useCmsCore', () => ({ useCmsClient: () => cms }))

const sources = [
  { id: 'a', name: '甲源', url: 'https://a.example', isEnabled: true },
  { id: 'b', name: '乙源', url: 'https://b.example', isEnabled: true },
]
const store = useSettingStore.getState()
let root: Root
let current: ReturnType<typeof useSearchSuggestions>
let network: ReturnType<typeof vi.fn>

function Suggestions() {
  const { searchHistory } = useSearchHistory()
  current = useSearchSuggestions(searchHistory)
  return null
}

function results(...titles: string[]): SearchResult {
  return {
    success: true,
    items: titles.map((vod_name, i) => ({ vod_id: String(i), vod_name })),
  }
}

function type(value: string) {
  act(() => current.fetchSuggestions(value))
}

function flush() {
  return act(async () => {
    await vi.advanceTimersByTimeAsync(500)
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  network = vi.fn()
  vi.stubGlobal('fetch', network)
  cms.search.mockReset()
  store.setSystemSettings({ tmdbEnabled: false })
  store.setSearchSettings({
    suggestionSourceId: undefined,
    isSearchHistoryVisible: true,
    isSearchHistoryEnabled: true,
  })
  useApiStore.setState({ videoAPIs: sources })
  useSearchStore.setState({
    searchHistory: [
      { id: '1', content: '夏日 Trip', createdAt: 1, updatedAt: 1 },
      { id: '2', content: '雪夜', createdAt: 0, updatedAt: 0 },
    ],
  })
  root = createRoot(document.createElement('div'))
  act(() => root.render(createElement(Suggestions)))
})

afterEach(() => {
  act(() => root.unmount())
  useSearchStore.setState({ searchHistory: [] })
  useApiStore.setState({ videoAPIs: [] })
  store.resetSettings()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('默认匹配可见历史，隐藏或关闭后立即停止展示且不请求网络', async () => {
  type('日   trip')
  expect(current.suggestions.map(item => item.title)).toEqual(['夏日 Trip'])
  act(() => store.setSearchSettings({ isSearchHistoryVisible: false }))
  expect(current.suggestions).toEqual([])
  act(() =>
    store.setSearchSettings({ isSearchHistoryVisible: true, isSearchHistoryEnabled: false }),
  )
  type('夜')
  await flush()
  expect(current.suggestions).toEqual([])
  expect(cms.search).not.toHaveBeenCalled()
  expect(network).not.toHaveBeenCalled()
})

it('只向选定源发送最后一次输入，限制联想数量并去重', async () => {
  act(() => store.setSearchSettings({ suggestionSourceId: 'b' }))
  cms.search.mockResolvedValueOnce(
    results(' ', ' 剧名', '剧名 ', ...Array.from({ length: 10 }, (_, i) => '标题' + i)),
  )
  type('剧')
  type('剧名')
  expect(cms.search).not.toHaveBeenCalled()
  await flush()
  expect(cms.search).toHaveBeenCalledTimes(1)
  expect(cms.search).toHaveBeenCalledWith(
    '剧名',
    { ...sources[1], retry: 0 },
    1,
    expect.any(AbortSignal),
  )
  expect(current.suggestions).toHaveLength(9)
  expect(current.suggestions.slice(0, 2).map(item => item.title)).toEqual(['剧名', '标题0'])
  expect(network).not.toHaveBeenCalled()
})

it('新输入立即撤销旧请求，清空后不显示迟到的结果', async () => {
  act(() => store.setSearchSettings({ suggestionSourceId: 'b' }))
  let finish!: (value: SearchResult) => void
  cms.search.mockReturnValueOnce(
    new Promise(resolve => {
      finish = resolve
    }),
  )
  type('旧词')
  await flush()
  const signal = cms.search.mock.calls[0][3]
  type('新词')
  expect(signal?.aborted).toBe(true)
  await act(async () => finish(results('旧词结果')))
  expect(current.suggestions).toEqual([])
  act(() => current.clearSuggestions())
  await flush()
  expect(cms.search).toHaveBeenCalledTimes(1)
  expect(current.isLoading).toBe(false)
})

it('停用、移除、改选来源时取消联想，不把先前的关键词转发给其他源', async () => {
  act(() => store.setSearchSettings({ suggestionSourceId: 'b' }))
  type('雪夜')
  act(() => useApiStore.setState({ videoAPIs: [sources[0], { ...sources[1], isEnabled: false }] }))
  await flush()
  type('雪')
  expect(current.suggestions[0].title).toBe('雪夜')
  act(() => useApiStore.setState({ videoAPIs: [sources[0]] }))
  type('雪夜')
  act(() => store.setSearchSettings({ suggestionSourceId: 'a' }))
  await flush()
  expect(cms.search).not.toHaveBeenCalled()
  expect(network).not.toHaveBeenCalled()
})

it('联想源失败时恢复可见历史，不改用其他接口', async () => {
  act(() => store.setSearchSettings({ suggestionSourceId: 'a' }))
  cms.search.mockRejectedValueOnce(new Error('offline'))
  type('夜')
  await flush()
  expect(current.suggestions.map(item => item.title)).toEqual(['雪夜'])
  expect(current.isLoading).toBe(false)
  expect(cms.search).toHaveBeenCalledTimes(1)
  expect(network).not.toHaveBeenCalled()
})

it('TMDB 开启时沿用原有电影和剧集搜索，不请求已设置的直连源', async () => {
  act(() => {
    store.setSearchSettings({ suggestionSourceId: 'a' })
    store.setSystemSettings({
      tmdbEnabled: true,
      tmdbApiToken: 'test',
      tmdbApiBaseUrl: 'https://tmdb.example/3',
    })
  })
  network.mockResolvedValueOnce(
    new Response(
      JSON.stringify({
        results: [
          { media_type: 'person', id: 1, name: '演员' },
          { media_type: 'tv', id: 2, name: '剧集' },
          { media_type: 'movie', id: 3, title: '电影' },
        ],
      }),
    ),
  )
  type('剧')
  await flush()
  expect(cms.search).not.toHaveBeenCalled()
  expect(network).toHaveBeenCalledTimes(1)
  expect(network.mock.calls[0][0]).toContain('https://tmdb.example/3/search/multi')
  expect(current.suggestions.map(item => item.title)).toEqual(['剧集', '电影'])
})
