import { useRef, useEffect, useState, useCallback, useMemo } from 'react'
import {
  createCmsClient,
  createDirectStrategy,
  createUrlPrefixProxyStrategy,
  type CmsClient,
  type VideoSource,
  type VideoItem,
  type DetailResult,
  type ListResult,
  type VideoCategory,
  type CmsClientConfig,
  type SearchResultEvent,
  type SearchProgressEvent,
  type SearchErrorEvent,
} from '@ouonnki/cms-core'
import { useSettingStore } from '@/shared/store/settingStore'
import { normalizeProxyPrefix } from '@/shared/config/api.config'
import { createListPager } from '@/shared/lib/listPager'
import { blockedContent, isMember } from '@/shared/lib/household'

let globalClient: CmsClient | null = null
let globalNetworkKey: string | null = null

function getCmsClient(config?: CmsClientConfig): CmsClient {
  const { network } = useSettingStore.getState()
  const normalizedProxyUrl = normalizeProxyPrefix(network.proxyUrl)
  const networkKey = [
    network.concurrencyLimit,
    network.isProxyEnabled ? 'proxy' : 'direct',
    network.isProxyEnabled ? normalizedProxyUrl : '',
  ].join('|')

  // 当网络设置变化时重建单例
  if (globalClient && globalNetworkKey !== networkKey) {
    globalClient.destroy()
    globalClient = null
  }

  if (!globalClient) {
    globalNetworkKey = networkKey
    globalClient = createCmsClient({
      proxyStrategy: network.isProxyEnabled
        ? createUrlPrefixProxyStrategy(normalizedProxyUrl)
        : createDirectStrategy(),
      concurrencyLimit: network.concurrencyLimit,
      ...config,
      ...(isMember() ? { allowContent: (title: string, category?: string) => !blockedContent(title, category) } : {}),
    })
  }
  return globalClient
}

/**
 * 销毁全局CmsClient
 */
export function destroyCmsClient(): void {
  if (globalClient) {
    globalClient.destroy()
    globalClient = null
    globalNetworkKey = null
  }
}

/**
 * 聚合搜索状态
 */
export interface AggregatedSearchState {
  /** 搜索结果 */
  results: VideoItem[]
  /** 是否正在加载 */
  loading: boolean
  /** 进度信息 */
  progress: {
    completed: number
    total: number
  }
  /** 错误信息 */
  error: string | null
}

/**
 * 聚合搜索Hook返回值
 */
export interface UseAggregatedSearchReturn extends AggregatedSearchState {
  /** 执行搜索 */
  search: (query: string, sources: VideoSource[]) => Promise<void>
  /** 中止搜索 */
  abort: () => void
  /** 清空结果 */
  clear: () => void
}

/**
 * 聚合搜索Hook
 * @param config 可选的客户端配置
 */
export function useAggregatedSearch(config?: CmsClientConfig): UseAggregatedSearchReturn {
  const networkKey = useSettingStore(
    state =>
      `${state.network.concurrencyLimit}|${state.network.isProxyEnabled}|${state.network.proxyUrl}`,
  )
  const client = useMemo(() => {
    void networkKey
    return getCmsClient(config)
  }, [config, networkKey])
  const abortRef = useRef<AbortController | null>(null)

  const [state, setState] = useState<AggregatedSearchState>({
    results: [],
    loading: false,
    progress: { completed: 0, total: 0 },
    error: null,
  })

  // 订阅事件
  useEffect(() => {
    const unsubResult = client.on('search:result', (event: SearchResultEvent) => {
      setState(prev => ({
        ...prev,
        results: [...prev.results, ...event.items],
      }))
    })

    const unsubProgress = client.on('search:progress', (event: SearchProgressEvent) => {
      setState(prev => ({
        ...prev,
        progress: { completed: event.completed, total: event.total },
      }))
    })

    const unsubError = client.on('search:error', (event: SearchErrorEvent) => {
      setState(prev => ({
        ...prev,
        error: event.error.message,
      }))
    })

    return () => {
      unsubResult()
      unsubProgress()
      unsubError()
    }
  }, [client])

  const search = useCallback(
    async (query: string, sources: VideoSource[]) => {
      // 中止之前的搜索
      abortRef.current?.abort()
      abortRef.current = new AbortController()

      setState({
        results: [],
        loading: true,
        progress: { completed: 0, total: sources.length },
        error: null,
      })

      try {
        await client.aggregatedSearch(query, sources, 1, abortRef.current.signal)
      } catch (error) {
        if ((error as Error).name !== 'AbortError') {
          setState(prev => ({
            ...prev,
            error: (error as Error).message,
          }))
        }
      } finally {
        setState(prev => ({
          ...prev,
          loading: false,
        }))
      }
    },
    [client],
  )

  const abort = useCallback(() => {
    abortRef.current?.abort()
  }, [])

  const clear = useCallback(() => {
    setState({
      results: [],
      loading: false,
      progress: { completed: 0, total: 0 },
      error: null,
    })
  }, [])

  return {
    ...state,
    search,
    abort,
    clear,
  }
}

/**
 * 视频详情状态
 */
export interface VideoDetailState {
  /** 详情结果 */
  detail: DetailResult | null
  /** 是否正在加载 */
  loading: boolean
  /** 错误信息 */
  error: string | null
}

/**
 * 视频详情Hook返回值
 */
export interface UseVideoDetailReturn extends VideoDetailState {
  /** 获取详情 */
  fetchDetail: (id: string, source: VideoSource) => Promise<DetailResult | null>
  /** 清空详情 */
  clear: () => void
}

/**
 * 视频详情Hook
 * @param config 可选的客户端配置
 */
export function useVideoDetail(config?: CmsClientConfig): UseVideoDetailReturn {
  const networkKey = useSettingStore(
    state =>
      `${state.network.concurrencyLimit}|${state.network.isProxyEnabled}|${state.network.proxyUrl}`,
  )
  const client = useMemo(() => {
    void networkKey
    return getCmsClient(config)
  }, [config, networkKey])

  const [state, setState] = useState<VideoDetailState>({
    detail: null,
    loading: false,
    error: null,
  })

  const fetchDetail = useCallback(
    async (id: string, source: VideoSource): Promise<DetailResult | null> => {
      setState({
        detail: null,
        loading: true,
        error: null,
      })

      try {
        const result = await client.getDetail(id, source)

        setState({
          detail: result,
          loading: false,
          error: result.success ? null : result.error || '获取详情失败',
        })

        return result
      } catch (error) {
        const errorMessage = (error as Error).message
        setState({
          detail: null,
          loading: false,
          error: errorMessage,
        })
        return null
      }
    },
    [client],
  )

  const clear = useCallback(() => {
    setState({
      detail: null,
      loading: false,
      error: null,
    })
  }, [])

  return {
    ...state,
    fetchDetail,
    clear,
  }
}

/**
 * 获取CmsClient实例的Hook
 * @param config 可选的客户端配置
 */
export function useCmsClient(config?: CmsClientConfig): CmsClient {
  const networkKey = useSettingStore(
    state =>
      `${state.network.concurrencyLimit}|${state.network.isProxyEnabled}|${state.network.proxyUrl}`,
  )
  return useMemo(() => {
    void networkKey
    return getCmsClient(config)
  }, [config, networkKey])
}

interface CmsVideoListOptions {
  page?: number
  pageSize?: number
  categoryId?: string
  includeCategories?: boolean
  config?: CmsClientConfig
}

/** 首页推荐和源浏览器共用列表请求，只有浏览器需要补取分类。 */
export function useCmsVideoList(
  source: VideoSource | null,
  { page = 1, pageSize, categoryId, includeCategories = false, config }: CmsVideoListOptions = {},
) {
  const client = useCmsClient(config)
  const [revision, setRevision] = useState(0)
  const retry = useCallback(() => setRevision(value => value + 1), [])
  const loadPage = useMemo(() => {
    if (!source?.isEnabled) return null
    const load = (index: number, signal: AbortSignal) =>
      client.listVideos(source, index, { categoryId, signal })
    return pageSize ? createListPager(load, pageSize) : load
  }, [client, source, categoryId, pageSize])
  const request = useMemo(() => ({ loadPage, page, revision }), [loadPage, page, revision])
  const [response, setResponse] = useState<{ request: typeof request; data: ListResult }>()
  const [catalog, setCatalog] = useState<{ source: VideoSource; categories: VideoCategory[] }>()

  // 条件改变的第一帧就隐藏旧结果，避免旧影片被当成新源的影片打开。
  const result = response?.request === request ? response.data : undefined
  const categories = catalog?.source === source ? catalog.categories : undefined

  useEffect(() => {
    const { loadPage, page } = request
    if (!loadPage) return
    const controller = new AbortController()
    const { signal } = controller

    loadPage(page, signal).then(
      data => {
        if (!signal.aborted) setResponse({ request, data })
      },
      () => {
        if (!signal.aborted) {
          setResponse({ request, data: { success: false, items: [], error: '请求失败' } })
        }
      },
    )
    return () => controller.abort()
  }, [request])

  useEffect(() => {
    if (!includeCategories || !source || !result?.success || categories?.length) return
    if (result.categories?.length) {
      setCatalog({ source, categories: result.categories })
      return
    }
    // 部分 CMS 的 videolist 不带 class，分类接口失败也不阻塞影片展示。
    if (categories) return
    const controller = new AbortController()
    client
      .listCategories(source, controller.signal)
      .catch(() => [])
      .then(categories => {
        if (!controller.signal.aborted) setCatalog({ source, categories })
      })
    return () => controller.abort()
  }, [client, source, result, categories, includeCategories])

  return {
    items: result?.items ?? [],
    pagination: result?.pagination,
    categories: categories ?? [],
    loading: Boolean(source?.isEnabled && !result),
    error: result?.success === false ? result.error || '获取列表失败' : null,
    retry,
  }
}
