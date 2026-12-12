import type {
  VideoItem,
  VideoSource,
  SearchResult,
  Pagination,
  RequestAdapter,
  ProxyStrategy,
  ApiPathConfig,
} from '../types'

import { DEFAULT_CLIENT_CONFIG } from '../types'
import { buildSearchUrl } from '../utils/url'

/**
 * 搜索配置
 */
export interface SearchConfig {
  requestAdapter: RequestAdapter
  proxyStrategy: ProxyStrategy
  apiConfig: ApiPathConfig
}

/**
 * 单源搜索
 * @param query 搜索关键词
 * @param source 视频源
 * @param config 搜索配置
 */
export async function searchVideos(
  query: string,
  source: VideoSource,
  config: SearchConfig,
  page: number = 1,
  signal?: AbortSignal,
): Promise<SearchResult> {
  const { requestAdapter, proxyStrategy, apiConfig } = config
  // 上层信号可能贯穿多源、多页。适配器只监听本次请求，正文读取结束后释放。
  const request = new AbortController()
  const cancel = () => request.abort()
  let bodyTimer: ReturnType<typeof setTimeout> | undefined

  try {
    if (signal?.aborted) throw signal.reason
    signal?.addEventListener('abort', cancel, { once: true })
    if (!query) {
      return {
        success: false,
        items: [],
        error: '缺少搜索参数',
      }
    }

    if (!source || !source.url) {
      return {
        success: false,
        items: [],
        error: '无效的API配置',
      }
    }

    const apiUrl = buildSearchUrl(source.url, query, page, apiConfig, source.apiConfig)
    const finalUrl = proxyStrategy.shouldProxy(apiUrl) ? proxyStrategy.applyProxy(apiUrl) : apiUrl

    const response = await requestAdapter.fetch(finalUrl, {
      headers: apiConfig.search.headers,
      timeout: source.timeout,
      retry: source.retry,
      signal: request.signal,
    })

    if (!response.ok) {
      return {
        success: false,
        items: [],
        error: `API请求失败: ${response.status}`,
        timedOut: response.status === 408 || response.status === 504,
      }
    }

    // fetch 在收到响应头时已完成。单独限制正文读取时间，避免一个停滞的源占满并发名额。
    const bodyTimeout = new Promise<never>((_, reject) => {
      bodyTimer = setTimeout(
        () => reject(new DOMException('response timeout', 'TimeoutError')),
        source.timeout ?? DEFAULT_CLIENT_CONFIG.defaultTimeout,
      )
    })
    const data = await Promise.race([response.json(), bodyTimeout])

    if (!data || !Array.isArray(data.list)) {
      return {
        success: false,
        items: [],
        error: 'API返回的数据格式无效',
      }
    }

    // 添加源信息到每个结果
    const items: VideoItem[] = data.list.map((item: VideoItem) => ({
      ...item,
      source_name: source.name,
      source_code: source.id,
      api_url: source.url,
    }))

    // 解析分页信息
    const pagination: Pagination = {
      page: Number(data.page) || page,
      totalPages: Number(data.pagecount) || 0,
      totalResults: Number(data.total) || 0,
    }

    return {
      success: true,
      items,
      pagination,
    }
  } catch (error) {
    return {
      success: false,
      items: [],
      timedOut: (error as Error)?.name === 'TimeoutError',
      error: error instanceof Error ? error.message : '请求处理失败',
    }
  } finally {
    clearTimeout(bodyTimer)
    signal?.removeEventListener('abort', cancel)
    request.abort()
  }
}
