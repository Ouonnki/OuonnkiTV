import type { CoreUserState } from './merge'
import { blockedByMember, type SyncUser } from '@/shared/lib/household'

/** 授权列表由服务器生成。旧设备只可合并开关状态，不能追加源、订阅或覆盖管理员的接口配置。 */
export function restrictMemberState(
  state: CoreUserState,
  server: CoreUserState,
  user: SyncUser | null,
  local: CoreUserState,
) {
  if (user?.role !== 'member') return state
  // 管理员分配的订阅子源在成员侧没有父订阅。不能取通用订阅合并后的列表作为开关来源。
  const latest = (local.sourcesVersion ?? 0) > (server.sourcesVersion ?? 0) ? local : server
  const preferences = new Map(latest.videoSources?.map(source => [source.id, source.isEnabled]))
  const sources = (server.videoSources ?? []).map(source => ({
    ...source,
    isEnabled: preferences.get(source.id) ?? source.isEnabled,
  }))
  const allowed = new Set(sources.map(source => source.id))
  return {
    ...state,
    videoSources: sources,
    subscriptions: [],
    favorites: state.favorites.filter(favorite => {
      if (favorite.sourceType === 'tmdb') {
        return !blockedByMember(user, favorite.media.title, favorite.media.originalTitle)
      }
      const media = favorite.media
      return allowed.has(media.sourceCode) && !blockedByMember(user, media.vodName, media.typeName)
    }),
    viewingHistory: state.viewingHistory.filter(item =>
      allowed.has(item.sourceCode) && !blockedByMember(user, item.title, item.episodeName),
    ),
    searchHistory: state.searchHistory.filter(item => !blockedByMember(user, item.content)),
    tombstones: state.tombstones?.filter(item => !item.id.startsWith('src:') && !item.id.startsWith('sub:')),
  }
}
