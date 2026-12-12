import type { ApiPathConfig } from '../types'
import { DEFAULT_API_CONFIG } from '../types'

export interface ApiPathOverride {
  search?: string
  detail?: string
}

/** 列表展示与详情请求必须接受相同的影片 ID。 */
export const isValidVideoId = (id: string) => /^[\w-]+$/.test(id)

/**
 * 构建API URL
 * @param baseUrl 基础URL
 * @param configPath API路径模板
 * @param queryValue 查询值
 * @param overridePath 视频源自定义路径
 */
export function buildApiUrl(
  baseUrl: string,
  configPath: string,
  queryValue: string,
  overridePath?: ApiPathOverride,
): string {
  // 移除 baseUrl 末尾的斜杠
  const url = baseUrl.replace(/\/+$/, '')

  // 视频源自定义路径优先于客户端默认路径
  const effectiveConfigPath = overridePath?.search ?? overridePath?.detail ?? configPath

  // 提取 configPath 的路径部分和参数部分
  // configPath 格式如: /api.php/provide/vod/?ac=videolist&wd=
  const [pathPart, queryPart = ''] = effectiveConfigPath.split('?')
  const normalizedPath = pathPart.replace(/\/+$/, '').toLowerCase()
  const normalizedUrl = url.toLowerCase()

  // 检查 baseUrl 是否已经包含路径部分
  // 很多源地址是 https://domain.com/api.php/provide/vod/
  if (
    normalizedPath.length > 0 &&
    (normalizedUrl.endsWith(normalizedPath) || normalizedUrl.includes(normalizedPath))
  ) {
    // 如果 baseUrl 已经包含路径，则只追加参数
    const prefix = url.includes('?') ? '&' : '?'
    return `${url}${prefix}${queryPart}${queryValue}`
  }

  // 否则，拼接完整路径
  return `${url}${effectiveConfigPath}${queryValue}`
}

/**
 * 构建搜索URL
 */
export function buildSearchUrl(
  baseUrl: string,
  query: string,
  page: number = 1,
  apiConfig: ApiPathConfig = DEFAULT_API_CONFIG,
  sourceApiConfig?: Partial<ApiPathConfig>,
): string {
  const pageParam = page > 1 ? `&pg=${page}` : ''
  const overridePath = sourceApiConfig?.search?.path
  return buildApiUrl(
    baseUrl,
    apiConfig.search.path,
    encodeURIComponent(query) + pageParam,
    overridePath ? { search: overridePath } : undefined,
  )
}

/**
 * 构建详情URL
 */
export function buildDetailUrl(
  baseUrl: string,
  id: string,
  apiConfig: ApiPathConfig = DEFAULT_API_CONFIG,
  sourceDetailConfig?: Partial<ApiPathConfig['detail']>,
): string {
  const overridePath = sourceDetailConfig?.path
  return buildApiUrl(
    baseUrl,
    apiConfig.detail.path,
    id,
    overridePath ? { detail: overridePath } : undefined,
  )
}

/** 目录和搜索共用源路径与固定参数，目录不传关键词。 */
export function buildListUrl(
  baseUrl: string,
  page: number = 1,
  options: { path?: string; categoryId?: string; categoriesOnly?: boolean } = {},
): string {
  const template = options.path || DEFAULT_API_CONFIG.search.path
  const [base, query] = baseUrl.split('#')[0].split(/\?(.*)/)
  const [endpoint, search] = buildApiUrl(base, template, '').split(/\?(.*)/)
  const params = new URLSearchParams(query)
  const defaults = new URLSearchParams(search)
  // 自定义搜索模板末尾的占位参数也可能名为 keyword 等。
  for (const [key, value] of defaults) {
    if (value) params.set(key, value)
  }
  for (const key of ['wd', 'ids', 't', 'pg']) params.delete(key)
  params.set('ac', options.categoriesOnly ? 'list' : defaults.get('ac') || 'videolist')
  if (options.categoryId) params.set('t', options.categoryId)
  if (page > 1) params.set('pg', String(page))
  return `${endpoint}?${params}`
}
