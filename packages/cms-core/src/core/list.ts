import type {
  ApiPathConfig,
  ListOptions,
  ListResult,
  ProxyStrategy,
  RequestAdapter,
  VideoCategory,
  VideoItem,
  VideoSource,
} from '../types'
import { DEFAULT_API_CONFIG } from '../types'
import { buildListUrl, isValidVideoId } from '../utils/url'

export interface ListConfig {
  requestAdapter: RequestAdapter
  proxyStrategy: ProxyStrategy
  apiConfig?: ApiPathConfig
}

function text(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return typeof value === 'string' ? value.trim() : ''
}

function positiveInteger(value: unknown): number {
  const number = Number(text(value))
  return Number.isSafeInteger(number) && number > 0 ? number : 0
}

function parseCategories(raw: unknown): VideoCategory[] {
  if (!Array.isArray(raw)) return []
  const categories = new Map<string, VideoCategory>()
  for (const item of raw) {
    const id = text(item?.type_id)
    const name = text(item?.type_name)
    if (id && name && !categories.has(id)) categories.set(id, { id, name })
  }
  return [...categories.values()]
}

function parseItems(list: unknown[], source: VideoSource): VideoItem[] {
  const items = new Map<string, VideoItem>()
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue
    const item = raw as Partial<VideoItem>
    const id = text(item.vod_id)
    const name = text(item.vod_name)
    if (!isValidVideoId(id) || !name || items.has(id)) continue
    items.set(id, {
      ...item,
      vod_id: id,
      vod_name: name,
      vod_pic: text(item.vod_pic),
      vod_year: text(item.vod_year),
      vod_remarks: text(item.vod_remarks),
      type_name: text(item.type_name),
      source_name: source.name,
      source_code: source.id,
      api_url: source.url,
    })
  }
  return [...items.values()]
}

async function requestList(
  source: VideoSource,
  { requestAdapter, proxyStrategy, apiConfig = DEFAULT_API_CONFIG }: ListConfig,
  page: number,
  options: ListOptions & { categoriesOnly?: boolean },
): Promise<Record<string, unknown>> {
  if (!source?.url) throw new Error('无效的API配置')
  if (options.signal?.aborted) throw options.signal.reason
  const search = source.apiConfig?.search
  const url = buildListUrl(source.url, page, {
    path: search?.path || apiConfig.search.path,
    categoryId: options.categoryId,
    categoriesOnly: options.categoriesOnly,
  })
  const response = await requestAdapter.fetch(
    proxyStrategy.shouldProxy(url) ? proxyStrategy.applyProxy(url) : url,
    {
      headers: search?.headers ?? apiConfig.search.headers,
      timeout: source.timeout,
      retry: source.retry,
      signal: options.signal,
    },
  )
  if (!response.ok) throw new Error(`API请求失败: ${response.status}`)
  const data = await response.json()
  if (options.signal?.aborted) throw options.signal.reason
  if (!data || typeof data !== 'object') throw new Error('API返回的数据格式无效')
  return data
}

/** 部分源仅在 ac=list 时返回分类，按需单独获取。 */
export async function listCategories(
  source: VideoSource,
  config: ListConfig,
  signal?: AbortSignal,
): Promise<VideoCategory[]> {
  const data = await requestList(source, config, 1, { categoriesOnly: true, signal })
  return parseCategories(data.class)
}

/** 不传页码和分类时仍然只请求一次最新列表。 */
export async function listVideos(
  source: VideoSource,
  config: ListConfig,
  page: number = 1,
  options: ListOptions = {},
): Promise<ListResult> {
  try {
    const data = await requestList(source, config, page, options)
    if (!Array.isArray(data.list)) throw new Error('API返回的数据格式无效')

    const totalResults = positiveInteger(data.total)
    const limit = positiveInteger(data.limit)
    return {
      success: true,
      items: parseItems(data.list, source),
      rawCount: data.list.length,
      categories: parseCategories(data.class),
      pagination: {
        page: positiveInteger(data.page) || page,
        totalPages: positiveInteger(data.pagecount) || (limit ? Math.ceil(totalResults / limit) : 0),
        totalResults,
      },
    }
  } catch (error) {
    return {
      success: false,
      items: [],
      error: error instanceof Error ? error.message : '请求处理失败',
    }
  }
}
