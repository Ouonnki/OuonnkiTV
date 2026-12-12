import type { VideoSource } from '@ouonnki/cms-core'
import { v5 as uuidv5 } from 'uuid'
import { generateCmsFavoriteId, useFavoritesStore } from '@/features/favorites/store/favoritesStore'
import { getPublicEnv } from '@/shared/config/runtimeEnv'
import { getHistoryItemKey } from '@/shared/lib/viewingHistory'
import { updateLocalData } from '@/shared/lib/localDataUpdate'
import { useApiStore } from '@/shared/store/apiStore'
import { useSearchStore } from '@/shared/store/searchStore'
import { useSettingStore } from '@/shared/store/settingStore'
import {
  extractSubscriptionId,
  isSubscriptionSource,
  useSubscriptionStore,
} from '@/shared/store/subscriptionStore'
import { useViewingHistoryStore } from '@/shared/store/viewingHistoryStore'
import type { VideoSourceSubscription } from '@/shared/types/subscription'
import {
  favoriteTombstoneId,
  historyTombstoneId,
  searchTombstoneId,
  sourceTombstoneId,
  subscriptionTombstoneId,
  useTombstoneStore,
} from '@/shared/sync/tombstoneStore'
import { isPrivateSource, isPrivateUrl } from './export'
import { selectedScopes, type BackupScope, type ImportMode, type PersonalBackup } from './schema'

interface Summary {
  scope: BackupScope
  added: number
  conflicts: number
  removed: number
  protectedCount: number
}

function planList<T>(
  scope: BackupScope,
  current: T[],
  incoming: T[],
  mode: ImportMode,
  key: (item: T) => string,
  protect: (item: T) => boolean = () => false,
) {
  const before = new Map(current.map(item => [key(item), item]))
  const values = new Map(incoming.map(item => [key(item), item]))
  const removed: string[] = []
  const summary: Summary = { scope, added: 0, conflicts: 0, removed: 0, protectedCount: 0 }
  for (const [id, item] of before) {
    if (values.has(id)) summary.conflicts++
    if (protect(item)) {
      values.set(id, item)
      summary.protectedCount++
    } else if (!values.has(id)) {
      if (mode === 'merge') values.set(id, item)
      else removed.push(id)
    }
  }
  summary.added = [...values.keys()].filter(id => !before.has(id)).length
  summary.removed = removed.length
  return { before, values: [...values.values()], removed, summary }
}

function planSettings(data: PersonalBackup) {
  const current = useSettingStore.getState()
  const { system, network, search, playback } = data.settings ?? {}
  const nextNetwork = { ...network }
  const nextSystem = { ...system }
  // 脱敏项或已有的本地凭据不会被导入内容清空或转发至其他服务器。
  if (isPrivateUrl(current.network.proxyUrl)) delete nextNetwork.proxyUrl
  if (current.system.tmdbApiToken || getPublicEnv('OKI_TMDB_API_TOKEN')) {
    delete nextSystem.tmdbApiToken
    delete nextSystem.tmdbApiBaseUrl
  }
  if (isPrivateUrl(current.system.tmdbApiBaseUrl)) delete nextSystem.tmdbApiBaseUrl
  if (isPrivateUrl(current.system.tmdbImageBaseUrl)) delete nextSystem.tmdbImageBaseUrl
  const { adFilteringEnabled, ...player } = playback ?? {}
  const ad = data.adFilteringEnabled ?? adFilteringEnabled
  return {
    network: { ...current.network, ...nextNetwork },
    search: { ...current.search, ...search },
    system: { ...current.system, ...nextSystem },
    playback: { ...current.playback, ...player },
    ad,
  }
}

/** 计划只读。未选范围和缺省范围都不能被解释为空列表。 */
export function planRestore(data: PersonalBackup, scopes: BackupScope[], mode: ImportMode) {
  const selected = selectedScopes(data).filter(scope => scopes.includes(scope))
  const api = useApiStore.getState()
  const feeds = useSubscriptionStore.getState()
  const favorites = useFavoritesStore.getState()
  const history = useViewingHistoryStore.getState()
  const search = useSearchStore.getState()
  const settings = useSettingStore.getState()
  const tombstones = useTombstoneStore.getState()
  const deletedAt = new Map(tombstones.tombstones.map(t => [t.id, t.deletedAt]))
  const rows: Summary[] = []
  const removed: string[] = []
  const refresh: string[] = []
  const now = Date.now()
  const restoredAt = (id: string) => Math.max(now, (deletedAt.get(id) ?? 0) + 1)
  const manualIds = new Map<string, string>()
  const feedIds = new Map<string, string>()
  const remap = (id: string) => {
    const subId = extractSubscriptionId(id)
    if (subId && feedIds.has(subId))
      return `sub:${feedIds.get(subId)}:${id.slice(id.lastIndexOf(':') + 1)}`
    return manualIds.get(id) ?? id
  }

  const nextSettings = planSettings(data)
  let sources = api.videoAPIs
  let subscriptions = feeds.subscriptions
  let nextFavorites = favorites.favorites
  let nextHistory = history.viewingHistory
  let nextSearch = search.searchHistory
  if (selected.includes('videoSources')) {
    const manual = sources.filter(item => !isSubscriptionSource(item.id))
    const incoming = data.videoSources!.map((source): VideoSource => {
      const existing = manual.find(item => item.name === source.name && item.url === source.url)
      const id =
        existing?.id ?? source.id ?? uuidv5(JSON.stringify([source.name, source.url]), uuidv5.URL)
      if (source.id) manualIds.set(source.id, id)
      return {
        ...source,
        id,
        detailUrl: source.detailUrl || source.url,
        isEnabled: source.isEnabled ?? true,
        updatedAt: new Date(restoredAt(sourceTombstoneId(id))),
      }
    })
    const plan = planList('videoSources', manual, incoming, mode, item => item.id, isPrivateSource)
    rows.push(plan.summary)
    removed.push(...plan.removed.map(sourceTombstoneId))
    sources = [...plan.values, ...sources.filter(item => isSubscriptionSource(item.id))]
  }
  if (selected.includes('subscriptions')) {
    const incoming = data.subscriptions!.map((sub): VideoSourceSubscription => {
      const existing = feeds.subscriptions.find(item => item.url === sub.url)
      const id = existing?.id ?? sub.id ?? uuidv5(sub.url, uuidv5.URL)
      if (sub.id) feedIds.set(sub.id, id)
      const deleted = deletedAt.get(subscriptionTombstoneId(id))
      return {
        sourceCount: 0,
        lastRefreshedAt: null,
        lastRefreshSuccess: false,
        lastRefreshError: null,
        createdAt: sub.createdAt ? new Date(sub.createdAt) : new Date(now),
        ...existing,
        id,
        url: sub.url,
        name: sub.name || new URL(sub.url).hostname,
        refreshInterval: sub.refreshInterval ?? 60,
        ...(deleted ? { restoredAt: Math.max(now, deleted + 1) } : {}),
      }
    })
    const plan = planList(
      'subscriptions',
      subscriptions,
      incoming,
      mode,
      sub => sub.id,
      sub => isPrivateUrl(sub.url),
    )
    rows.push(plan.summary)
    removed.push(...plan.removed.map(subscriptionTombstoneId))
    subscriptions = plan.values
    const discarded = new Set(plan.removed)
    for (const sub of subscriptions) {
      const existing = feeds.subscriptions.find(item => item.id === sub.id)
      if (existing?.url === sub.url) continue
      discarded.add(sub.id)
      refresh.push(sub.id)
    }
    sources = sources.filter(item => {
      const subId = extractSubscriptionId(item.id)
      if (!subId || !discarded.has(subId)) return true
      removed.push(sourceTombstoneId(item.id))
      return false
    })
  }
  if (selected.includes('settings')) {
    if (nextSettings.search.suggestionSourceId) {
      nextSettings.search.suggestionSourceId = remap(nextSettings.search.suggestionSourceId)
    }
    rows.push({ scope: 'settings', added: 0, conflicts: 1, removed: 0, protectedCount: 0 })
  }
  if (selected.includes('favorites')) {
    const incoming = data.favorites!.map(item => {
      if (item.sourceType === 'tmdb')
        return { ...item, id: `tmdb_${item.media.mediaType}_${item.media.id}` }
      const sourceCode = remap(item.media.sourceCode)
      return {
        ...item,
        id: generateCmsFavoriteId(item.media.vodId, sourceCode),
        media: { ...item.media, sourceCode },
      }
    })
    const plan = planList('favorites', nextFavorites, incoming, mode, item => item.id)
    rows.push(plan.summary)
    removed.push(...plan.removed.map(favoriteTombstoneId))
    nextFavorites = plan.values.map(item => {
      const old = plan.before.get(item.id)
      if (old && (old === item || (mode === 'merge' && old.updatedAt >= item.updatedAt))) return old
      if (old || deletedAt.has(favoriteTombstoneId(item.id)))
        return { ...item, updatedAt: restoredAt(favoriteTombstoneId(item.id)) }
      return item
    })
  }
  if (selected.includes('viewingHistory')) {
    const incoming = data.viewingHistory!.map(item => ({
      ...item,
      sourceCode: remap(item.sourceCode),
    }))
    const plan = planList('viewingHistory', nextHistory, incoming, mode, getHistoryItemKey)
    rows.push(plan.summary)
    removed.push(...plan.removed.map(historyTombstoneId))
    nextHistory = plan.values
      .map(item => {
        const key = getHistoryItemKey(item)
        const old = plan.before.get(key)
        if (old && (old === item || (mode === 'merge' && old.timestamp >= item.timestamp)))
          return old
        if (old || deletedAt.has(historyTombstoneId(key)))
          return { ...item, relinkedAt: restoredAt(historyTombstoneId(key)) }
        return item
      })
      .sort((a, b) => b.timestamp - a.timestamp)
  }
  if (selected.includes('searchHistory')) {
    const plan = planList(
      'searchHistory',
      nextSearch,
      data.searchHistory!,
      mode,
      item => item.content,
    )
    rows.push(plan.summary)
    removed.push(...plan.removed.map(searchTombstoneId))
    nextSearch = plan.values
      .map(item => {
        const old = plan.before.get(item.content)
        if (old && (old === item || (mode === 'merge' && old.updatedAt >= item.updatedAt)))
          return old
        if (old || deletedAt.has(searchTombstoneId(item.content)))
          return { ...item, updatedAt: restoredAt(searchTombstoneId(item.content)) }
        return item
      })
      .sort((a, b) => b.updatedAt - a.updatedAt)
  }
  const apply = () => {
    if (!rows.length) throw new Error('请选择要导入的数据')
    if (
      api !== useApiStore.getState() ||
      feeds !== useSubscriptionStore.getState() ||
      favorites !== useFavoritesStore.getState() ||
      history !== useViewingHistoryStore.getState() ||
      search !== useSearchStore.getState() ||
      settings !== useSettingStore.getState() ||
      tombstones !== useTombstoneStore.getState()
    ) {
      throw new Error('本地数据已变化，请重新预览后确认')
    }
    updateLocalData(() => {
      const { ad, ...settingsPatch } = nextSettings
      if (selected.includes('settings')) {
        useSettingStore.setState({
          ...settingsPatch,
          settingsVersion: settings.settingsVersion + 1,
        })
      }
      if (sources !== api.videoAPIs || (selected.includes('settings') && ad !== undefined)) {
        useApiStore.setState({
          videoAPIs: sources,
          sourcesVersion: api.sourcesVersion + 1,
          adFilteringEnabled: selected.includes('settings')
            ? (ad ?? api.adFilteringEnabled)
            : api.adFilteringEnabled,
        })
      }
      if (subscriptions !== feeds.subscriptions) {
        useSubscriptionStore.setState({
          subscriptions,
          subscriptionsVersion: feeds.subscriptionsVersion + 1,
        })
      }
      if (nextFavorites !== favorites.favorites) {
        useFavoritesStore.setState({ favorites: nextFavorites, selectedIds: new Set() })
        useFavoritesStore.getState()._applyFilters()
      }
      if (nextHistory !== history.viewingHistory)
        useViewingHistoryStore.setState({ viewingHistory: nextHistory })
      if (nextSearch !== search.searchHistory)
        useSearchStore.setState({ searchHistory: nextSearch })
      tombstones.recordTombstones(removed.map(id => ({ id, deletedAt: now })))
    })
    for (const id of refresh) void feeds.refreshSubscription(id)
  }
  return { rows, apply }
}
