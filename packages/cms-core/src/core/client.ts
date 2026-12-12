import type {
  VideoItem,
  VideoCategory,
  ListOptions,
  ListResult,
  VideoSource,
  SearchResult,
  DetailResult,
  CmsClientConfig,
  CmsEventType,
  EventHandler,
  EventByType,
  ApiPathConfig,
} from '../types'
import { DEFAULT_API_CONFIG, DEFAULT_CLIENT_CONFIG, DEFAULT_M3U8_PATTERN } from '../types'
import { createEventEmitter } from '../events'
import { createFetchAdapter } from '../adapters/fetch.adapter'
import { createDirectStrategy } from '../adapters/proxy.adapter'
import { searchVideos, type SearchConfig } from './search'
import { getVideoDetail, type DetailConfig } from './detail'
import { listVideos, listCategories, type ListConfig } from './list'
import { createAggregatedSearch } from './aggregator'
import { parsePlayUrl as parsePlayUrlFn, type ParsedEpisodes } from './parser'

/**
 * CMS客户端接口
 */
export interface CmsClient {
  // 事件订阅
  on<T extends CmsEventType>(type: T, handler: EventHandler<EventByType<T>>): () => void
  off<T extends CmsEventType>(type: T, handler: EventHandler<EventByType<T>>): void
  once<T extends CmsEventType>(type: T, handler: EventHandler<EventByType<T>>): () => void

  // 搜索
  search(query: string, source: VideoSource, page?: number, signal?: AbortSignal): Promise<SearchResult>
  aggregatedSearch(
    query: string,
    sources: VideoSource[],
    page: number,
    signal?: AbortSignal,
  ): Promise<VideoItem[]>

  // 单源目录，不带搜索关键词
  listVideos(source: VideoSource, page?: number, options?: ListOptions): Promise<ListResult>
  listCategories(source: VideoSource, signal?: AbortSignal): Promise<VideoCategory[]>

  // 详情
  getDetail(id: string, source: VideoSource, signal?: AbortSignal): Promise<DetailResult>

  // 工具方法
  parsePlayUrl(playUrl: string, playFrom?: string): ParsedEpisodes

  // 销毁
  destroy(): void
}

/**
 * 创建CMS客户端
 * @param config 客户端配置
 */
export function createCmsClient(config?: CmsClientConfig): CmsClient {
  const {
    allowContent,
    apiConfig = DEFAULT_API_CONFIG,
    requestAdapter = createFetchAdapter(),
    proxyStrategy = createDirectStrategy(),
    defaultTimeout = DEFAULT_CLIENT_CONFIG.defaultTimeout,
    defaultRetry = DEFAULT_CLIENT_CONFIG.defaultRetry,
    concurrencyLimit = DEFAULT_CLIENT_CONFIG.concurrencyLimit,
    m3u8Pattern = DEFAULT_M3U8_PATTERN,
  } = config || {}

  // 合并API配置
  const mergedApiConfig: ApiPathConfig = {
    search: { ...DEFAULT_API_CONFIG.search, ...apiConfig.search },
    detail: { ...DEFAULT_API_CONFIG.detail, ...apiConfig.detail },
  }

  // 创建事件发射器
  const emitter = createEventEmitter()

  // 搜索配置
  const searchConfig: SearchConfig = {
    requestAdapter,
    proxyStrategy,
    apiConfig: mergedApiConfig,
  }

  // 详情配置
  const detailConfig: DetailConfig = {
    requestAdapter,
    proxyStrategy,
    apiConfig: mergedApiConfig,
    m3u8Pattern,
  }

  // 列表配置
  const listConfig: ListConfig = {
    requestAdapter,
    proxyStrategy,
    apiConfig: mergedApiConfig,
  }

  const withDefaults = (source: VideoSource): VideoSource => ({
    ...source,
    timeout: source.timeout ?? defaultTimeout,
    retry: source.retry ?? defaultRetry,
  })

  const visibleItems = (items: VideoItem[]) => allowContent
    ? items.filter(item => allowContent(item.vod_name, item.type_name))
    : items

  const search = async (query: string, source: VideoSource, page = 1, signal?: AbortSignal) => {
    if (allowContent && !allowContent(query)) return { success: true, items: [] }
    const result = await searchVideos(query, withDefaults(source), searchConfig, page, signal)
    return { ...result, items: visibleItems(result.items) }
  }

  // 创建聚合搜索
  const aggregatedSearchFn = createAggregatedSearch(search, {
    concurrencyLimit,
    onProgress: (completed, total, source) => {
      emitter.emit({
        type: 'search:progress',
        source,
        completed,
        total,
      })
    },
    onResult: (items, source, pagination) => {
      emitter.emit({
        type: 'search:result',
        source,
        items,
        isIncremental: true,
        pagination,
      })
    },
  })

  return {
    // 事件方法
    on: emitter.on.bind(emitter),
    off: emitter.off.bind(emitter),
    once: emitter.once.bind(emitter),

    // 单源搜索
    search,

    async listVideos(source, page, options) {
      const result = await listVideos(withDefaults(source), listConfig, page, options)
      if (!allowContent) return result
      return {
        ...result,
        items: visibleItems(result.items),
        categories: result.categories?.filter(category => allowContent(category.name)),
      }
    },

    async listCategories(source, signal) {
      const categories = await listCategories(withDefaults(source), listConfig, signal)
      return allowContent ? categories.filter(category => allowContent(category.name)) : categories
    },

    // 聚合搜索
    async aggregatedSearch(
      query: string,
      sources: VideoSource[],
      page: number = 1,
      signal?: AbortSignal,
    ): Promise<VideoItem[]> {
      const startTime = Date.now()

      emitter.emit({
        type: 'search:start',
        query,
        sources,
        timestamp: startTime,
      })

      try {
        const results = await aggregatedSearchFn(query, sources, page, signal)

        emitter.emit({
          type: 'search:complete',
          query,
          totalItems: results.length,
          duration: Date.now() - startTime,
        })

        return results
      } catch (error) {
        if ((error as Error).name === 'AbortError') {
          emitter.emit({
            type: 'search:abort',
            query,
          })
        } else {
          emitter.emit({
            type: 'search:error',
            error: error as Error,
          })
        }
        throw error
      }
    },

    // 获取详情
    async getDetail(id: string, source: VideoSource, signal?: AbortSignal): Promise<DetailResult> {
      const sourceWithDefaults = withDefaults(source)

      emitter.emit({
        type: 'detail:start',
        id,
        source: sourceWithDefaults,
        timestamp: Date.now(),
      })

      try {
        let result = await getVideoDetail(id, sourceWithDefaults, detailConfig, signal)
        const info = result.videoInfo
        if (info && allowContent && !allowContent(info.title, info.type)) {
          result = { success: false, episodes: [], error: '该内容不在当前账号的可见范围内' }
        }

        if (result.success) {
          emitter.emit({
            type: 'detail:complete',
            id,
            source: sourceWithDefaults,
            videoInfo: result.videoInfo,
            episodes: result.episodes,
          })
        } else {
          emitter.emit({
            type: 'detail:error',
            id,
            source: sourceWithDefaults,
            error: new Error(result.error || '获取详情失败'),
          })
        }

        return result
      } catch (error) {
        emitter.emit({
          type: 'detail:error',
          id,
          source: sourceWithDefaults,
          error: error as Error,
        })
        throw error
      }
    },

    // 解析播放URL
    parsePlayUrl(playUrl: string, playFrom?: string): ParsedEpisodes {
      return parsePlayUrlFn(playUrl, playFrom)
    },

    // 销毁
    destroy(): void {
      emitter.removeAllListeners()
    },
  }
}
