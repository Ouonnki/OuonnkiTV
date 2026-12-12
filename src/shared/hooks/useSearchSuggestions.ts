import { useCallback, useEffect, useRef, useState } from 'react'
import type { VideoItem } from '@ouonnki/cms-core'
import { getTmdbClient, normalizeToMediaItem } from '@/shared/lib/tmdb'
import { useApiStore } from '@/shared/store/apiStore'
import { useSettingStore } from '@/shared/store/settingStore'
import type { SearchHistory } from '@/shared/types'
import { useCmsClient } from './useCmsCore'
import { useTmdbEnabled } from './useTmdbMode'

type TmdbSearchMultiParams = Parameters<ReturnType<typeof getTmdbClient>['search']['multi']>[0]
type TmdbSearchLanguage = NonNullable<TmdbSearchMultiParams['language']>

const MAX_SUGGESTIONS = 9
const normalize = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase()

export interface SearchSuggestion {
  id: string
  title: string
  label: string
}

function historySuggestions(history: SearchHistory, keyword: string): SearchSuggestion[] {
  const query = normalize(keyword)
  if (!query) return []
  return history
    .filter(item => normalize(item.content).includes(query))
    .slice(0, MAX_SUGGESTIONS)
    .map(item => ({ id: item.id, title: item.content, label: '搜索历史' }))
}

function sourceSuggestions(items: VideoItem[], sourceName: string): SearchSuggestion[] {
  const titles = new Map<string, SearchSuggestion>()
  for (const item of items) {
    if (typeof item.vod_name !== 'string') continue
    const title = item.vod_name.trim()
    const id = normalize(title)
    if (!id || titles.has(id)) continue
    titles.set(id, { id, title, label: sourceName })
    if (titles.size === MAX_SUGGESTIONS) break
  }
  return [...titles.values()]
}

async function tmdbSuggestions(keyword: string): Promise<SearchSuggestion[]> {
  const { results } = await getTmdbClient().search.multi({
    query: keyword,
    page: 1,
    language: useSettingStore.getState().system.tmdbLanguage as TmdbSearchLanguage,
    include_adult: false,
  })
  return results
    .filter(item => item.media_type === 'movie' || item.media_type === 'tv')
    .slice(0, MAX_SUGGESTIONS)
    .map(item => {
      const media = normalizeToMediaItem(
        item as unknown as Record<string, unknown>,
        item.media_type,
      )
      return {
        id: `${media.mediaType}-${media.id}`,
        title: media.title,
        label: media.mediaType === 'movie' ? '电影' : '剧集',
      }
    })
}

/** 只在用户输入时触发。未选源时仅在允许显示的本地历史中匹配。 */
export function useSearchSuggestions(history: SearchHistory) {
  const tmdbEnabled = useTmdbEnabled()
  const sourceId = useSettingStore(state => state.search.suggestionSourceId)
  const source = useApiStore(state =>
    !tmdbEnabled && sourceId
      ? state.videoAPIs.find(item => item.id === sourceId && item.isEnabled)
      : undefined,
  )
  const client = useCmsClient()
  const [query, setQuery] = useState('')
  const [remote, setRemote] = useState<SearchSuggestion[] | null>([])
  const pending = useRef<{
    controller: AbortController
    timer: ReturnType<typeof setTimeout>
  } | null>(null)

  const cancel = useCallback(() => {
    if (!pending.current) return
    clearTimeout(pending.current.timer)
    pending.current.controller.abort()
    pending.current = null
  }, [])

  const clearSuggestions = useCallback(() => {
    cancel()
    setQuery('')
    setRemote([])
  }, [cancel])

  // 配置改变时使原请求失效，不将已输入的词重新发送给另一个源。
  useEffect(() => {
    clearSuggestions()
    return cancel
  }, [cancel, clearSuggestions, client, source, tmdbEnabled])

  const fetchSuggestions = useCallback(
    (value: string) => {
      cancel()
      const keyword = value.trim()
      setQuery(keyword)
      if (!keyword || (!tmdbEnabled && !source)) {
        setRemote([])
        return
      }

      setRemote(null)
      const controller = new AbortController()
      const { signal } = controller
      const timer = setTimeout(
        async () => {
          let items: SearchSuggestion[] = []
          try {
            if (tmdbEnabled) {
              items = await tmdbSuggestions(keyword)
            } else if (source) {
              // 单源、仅首页、不重试。联想不能向聚合搜索广播事件。
              const result = await client.search(keyword, { ...source, retry: 0 }, 1, signal)
              if (result.success) items = sourceSuggestions(result.items, source.name)
            }
          } catch {
            // 请求异常时仍允许用户输入并正常提交搜索。
          }
          if (signal.aborted) return
          pending.current = null
          setRemote(items)
        },
        tmdbEnabled ? 100 : 300,
      )
      pending.current = { controller, timer }
    },
    [cancel, client, source, tmdbEnabled],
  )

  return {
    suggestions:
      !tmdbEnabled && remote?.length === 0 ? historySuggestions(history, query) : (remote ?? []),
    isLoading: remote === null,
    fetchSuggestions,
    clearSuggestions,
  }
}
