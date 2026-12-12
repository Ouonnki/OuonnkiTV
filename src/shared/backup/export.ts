import type { VideoSource } from '@ouonnki/cms-core'
import { useFavoritesStore } from '@/features/favorites/store/favoritesStore'
import { useApiStore } from '@/shared/store/apiStore'
import { useSearchStore } from '@/shared/store/searchStore'
import { useSettingStore } from '@/shared/store/settingStore'
import { isSubscriptionSource, useSubscriptionStore } from '@/shared/store/subscriptionStore'
import { useViewingHistoryStore } from '@/shared/store/viewingHistoryStore'
import { parseBackup, type BackupScope, type PersonalBackup } from './schema'

/** 除公开的 CMS 参数及空占位外，带查询参数的地址一律按敏感地址处理。 */
export function isPrivateUrl(value?: string | null): boolean {
  if (!value) return false
  try {
    const url = new URL(value, 'https://backup.invalid/')
    if (url.username || url.password || url.hash) return true
    if (!['http:', 'https:'].includes(url.protocol)) return true
    for (const [key, param] of url.searchParams) {
      if (param && !(key === 'ac' && /^(list|videolist|detail)$/.test(param))) return true
    }
    const path = decodeURIComponent(url.pathname)
    if (/\/(?:token|auth|secret|password|api[_-]?key|access[_-]?key|subscribe)\/[^/]+/i.test(path))
      return true
    return /\/[\w.-]{32,}/.test(path.replace(/\/[^/]+\.(?:jpe?g|png|webp|avif)$/i, ''))
  } catch {
    return true
  }
}

export function isPrivateSource(
  source: Pick<VideoSource, 'url' | 'detailUrl' | 'apiConfig'>,
): boolean {
  return (
    isPrivateUrl(source.url) ||
    isPrivateUrl(source.detailUrl) ||
    [source.apiConfig?.search, source.apiConfig?.detail].some(
      endpoint =>
        (!!endpoint?.headers && Object.keys(endpoint.headers).length > 0) ||
        isPrivateUrl(endpoint?.path),
    )
  )
}

export function exportBackup(scopes: BackupScope[], includeCredentials = false): PersonalBackup {
  const data: PersonalBackup = { meta: { version: '4.0', exportDate: new Date().toISOString() } }
  const api = useApiStore.getState()
  if (scopes.includes('settings')) {
    const { network, search, playback, system } = useSettingStore.getState()
    data.settings = {
      network: { ...network },
      search: { ...search },
      playback: { ...playback },
      system: { ...system },
    }
    data.adFilteringEnabled = api.adFilteringEnabled
    if (!includeCredentials) {
      delete data.settings.system!.tmdbApiToken
      if (isPrivateUrl(network.proxyUrl)) delete data.settings.network!.proxyUrl
      if (isPrivateUrl(system.tmdbApiBaseUrl)) delete data.settings.system!.tmdbApiBaseUrl
      if (isPrivateUrl(system.tmdbImageBaseUrl)) delete data.settings.system!.tmdbImageBaseUrl
    }
  }
  if (scopes.includes('videoSources')) {
    data.videoSources = api.videoAPIs.filter(
      s => !isSubscriptionSource(s.id) && (includeCredentials || !isPrivateSource(s)),
    )
  }
  if (scopes.includes('subscriptions')) {
    data.subscriptions = useSubscriptionStore
      .getState()
      .subscriptions.filter(s => includeCredentials || !isPrivateUrl(s.url))
  }
  if (scopes.includes('favorites')) {
    data.favorites = useFavoritesStore.getState().favorites.map(item => {
      if (includeCredentials) return item
      if (item.sourceType === 'cms') {
        return isPrivateUrl(item.media.vodPic)
          ? { ...item, media: { ...item.media, vodPic: '' } }
          : item
      }
      const media = { ...item.media }
      if (isPrivateUrl(media.posterPath)) media.posterPath = null
      if (isPrivateUrl(media.backdropPath)) media.backdropPath = null
      return { ...item, media }
    })
  }
  if (scopes.includes('viewingHistory')) {
    data.viewingHistory = useViewingHistoryStore
      .getState()
      .viewingHistory.map(item =>
        !includeCredentials && isPrivateUrl(item.imageUrl) ? { ...item, imageUrl: '' } : item,
      )
  }
  if (scopes.includes('searchHistory')) data.searchHistory = useSearchStore.getState().searchHistory
  // 同一套字段白名单兼顾导入和导出，避免复制订阅错误详情或其他运行时字段。
  return parseBackup(data)
}
