import { accountKey } from '@/shared/lib/household'
import { create } from 'zustand'
import { devtools, persist } from 'zustand/middleware'
import { immer } from 'zustand/middleware/immer'
import { v4 as uuidv4 } from 'uuid'
import { toast } from 'sonner'
import type { VideoSourceSubscription } from '@/shared/types/subscription'
import { useApiStore } from './apiStore'
import { useSettingStore } from './settingStore'
import {
  recordTombstones,
  sourceTombstoneId,
  subscriptionTombstoneId,
  useTombstoneStore,
} from '@/shared/sync/tombstoneStore'
import { INITIAL_CONFIG, type SubscriptionConfig } from '@/shared/config/initialConfig'
import { fetchRemoteJson } from '@/shared/lib/fetchSources'
import { buildSubscriptionSources } from '@/shared/lib/subscriptionSources'

// ==================== 工具函数 ====================

/** 判断视频源 ID 是否属于订阅源 */
export function isSubscriptionSource(sourceId: string): boolean {
  return sourceId.startsWith('sub:')
}

/** 从视频源 ID 提取订阅 ID */
export function extractSubscriptionId(sourceId: string): string | null {
  if (!isSubscriptionSource(sourceId)) return null
  return sourceId.slice(4, sourceId.lastIndexOf(':'))
}

// 刷新可由用户和定时器同时触发。旧响应不得覆盖新快照或恢复已移除的订阅。
const refreshTokens = new Map<string, symbol>()

// ==================== Store 定义 ====================

interface SubscriptionState {
  /** 所有订阅列表 */
  subscriptions: VideoSourceSubscription[]
  /** 订阅列表变更计数：服务端同步按 id 并集、冲突按此计数决胜（同步回写路径不递增） */
  subscriptionsVersion: number
}

interface SubscriptionActions {
  /** 添加新订阅（添加后立即拉取一次） */
  addSubscription: (url: string, name?: string, refreshInterval?: number) => Promise<void>
  /** 移除订阅（同时从 apiStore 移除对应视频源） */
  removeSubscription: (subscriptionId: string) => void
  /** 刷新指定订阅 */
  refreshSubscription: (subscriptionId: string) => Promise<void>
  /** 刷新所有订阅 */
  refreshAllSubscriptions: () => Promise<void>
  /** 更新订阅的自动刷新间隔 */
  setRefreshInterval: (subscriptionId: string, intervalMinutes: number) => void
  /** 判断 URL 是否已被订阅 */
  isUrlSubscribed: (url: string) => boolean
  /** 从 OKI_INITIAL_CONFIG 恢复并拉取订阅 */
  initializeEnvSubscriptions: () => Promise<void>
  /** 用指定订阅替换现有订阅并拉取 */
  replaceSubscriptions: (subscriptions: SubscriptionConfig[]) => Promise<void>
  /** 清空订阅及其视频源 */
  clearSubscriptions: () => void
}

type SubscriptionStore = SubscriptionState & SubscriptionActions

export const useSubscriptionStore = create<SubscriptionStore>()(
  devtools(
    persist(
      immer<SubscriptionStore>((set, get) => ({
        subscriptions: [],
        subscriptionsVersion: 0,

        addSubscription: async (url: string, name?: string, refreshInterval?: number) => {
          if (get().isUrlSubscribed(url)) {
            toast.error('该 URL 已存在订阅')
            return
          }

          // 尝试从 URL 推断名称
          let resolvedName = name || ''
          if (!resolvedName) {
            try {
              resolvedName = new URL(url).hostname
            } catch {
              resolvedName = '未命名订阅'
            }
          }

          const subscriptionId = uuidv4()
          const subscription: VideoSourceSubscription = {
            id: subscriptionId,
            name: resolvedName,
            url,
            sourceCount: 0,
            lastRefreshedAt: null,
            lastRefreshSuccess: false,
            lastRefreshError: null,
            refreshInterval: refreshInterval ?? 60,
            createdAt: new Date(),
          }

          set(state => {
            state.subscriptions.push(subscription)
            state.subscriptionsVersion += 1
          })

          // 立即拉取一次
          await get().refreshSubscription(subscriptionId)
        },

        removeSubscription: (subscriptionId: string) => {
          refreshTokens.delete(subscriptionId)
          const subscription = get().subscriptions.find(s => s.id === subscriptionId)
          useApiStore.getState().removeSubscriptionSources(subscriptionId)
          recordTombstones([{ id: subscriptionTombstoneId(subscriptionId), deletedAt: Date.now() }])

          set(state => {
            state.subscriptions = state.subscriptions.filter(s => s.id !== subscriptionId)
            state.subscriptionsVersion += 1
          })

          if (subscription) {
            toast.success(`已取消订阅「${subscription.name}」`)
          }
        },

        refreshSubscription: async (subscriptionId: string) => {
          const subscription = get().subscriptions.find(s => s.id === subscriptionId)
          if (!subscription) return

          const token = Symbol()
          refreshTokens.set(subscriptionId, token)
          const isCurrent = () =>
            refreshTokens.get(subscriptionId) === token &&
            get().subscriptions.some(s => s.id === subscriptionId && s.url === subscription.url)
          try {
            const rawSources = await fetchRemoteJson(subscription.url)
            if (!isCurrent()) return
            const sources = buildSubscriptionSources(
              subscriptionId,
              rawSources,
              useApiStore.getState().videoAPIs,
              useSettingStore.getState().network,
            )
            // 备份在同一毫秒内恢复并刷新时，重新拉取的子源也应晚于原删除标记。
            if (subscription.restoredAt) {
              const deleted = new Map(
                useTombstoneStore.getState().tombstones.map(t => [t.id, t.deletedAt]),
              )
              for (const source of sources) {
                const removedAt = deleted.get(sourceTombstoneId(source.id))
                if (removedAt && subscription.restoredAt > removedAt) {
                  source.updatedAt = new Date(
                    Math.max(new Date(source.updatedAt ?? 0).getTime(), removedAt + 1),
                  )
                }
              }
            }

            useApiStore.getState().replaceSubscriptionSources(subscriptionId, sources)

            set(state => {
              const sub = state.subscriptions.find(s => s.id === subscriptionId)
              if (sub) {
                sub.sourceCount = sources.length
                sub.sourceSnapshotAt = Math.max(Date.now(), (sub.sourceSnapshotAt ?? 0) + 1)
                sub.lastRefreshedAt = new Date()
                sub.lastRefreshSuccess = true
                sub.lastRefreshError = null
              }
              state.subscriptionsVersion += 1
            })

            toast.success(`订阅「${subscription.name}」已刷新，共 ${sources.length} 个源`)
          } catch (error) {
            if (!isCurrent()) return
            const errorMessage = error instanceof Error ? error.message : '未知错误'

            set(state => {
              const sub = state.subscriptions.find(s => s.id === subscriptionId)
              if (sub) {
                sub.lastRefreshedAt = new Date()
                sub.lastRefreshSuccess = false
                sub.lastRefreshError = errorMessage
              }
              state.subscriptionsVersion += 1
            })

            toast.error(`刷新订阅「${subscription.name}」失败：${errorMessage}`)
          } finally {
            if (refreshTokens.get(subscriptionId) === token) refreshTokens.delete(subscriptionId)
          }
        },

        refreshAllSubscriptions: async () => {
          const { subscriptions } = get()
          if (subscriptions.length === 0) return

          await Promise.allSettled(subscriptions.map(sub => get().refreshSubscription(sub.id)))
        },

        setRefreshInterval: (subscriptionId: string, intervalMinutes: number) => {
          set(state => {
            const sub = state.subscriptions.find(s => s.id === subscriptionId)
            if (sub) {
              sub.refreshInterval = intervalMinutes
              state.subscriptionsVersion += 1
            }
          })
        },

        isUrlSubscribed: (url: string) => {
          return get().subscriptions.some(s => s.url === url)
        },

        replaceSubscriptions: async subscriptions => {
          refreshTokens.clear()
          const previous = get().subscriptions

          const normalizedSubscriptions: VideoSourceSubscription[] = subscriptions.map(sub => ({
            id: sub.id || previous.find(item => item.url === sub.url)?.id || uuidv4(),
            name:
              sub.name ||
              (() => {
                try {
                  return new URL(sub.url).hostname
                } catch {
                  return '未命名订阅'
                }
              })(),
            url: sub.url,
            sourceCount: sub.sourceCount ?? 0,
            lastRefreshedAt: sub.lastRefreshedAt ? new Date(sub.lastRefreshedAt) : null,
            lastRefreshSuccess: sub.lastRefreshSuccess ?? false,
            lastRefreshError: sub.lastRefreshError ?? null,
            refreshInterval: sub.refreshInterval ?? 60,
            createdAt: sub.createdAt ? new Date(sub.createdAt) : new Date(),
          }))

          // 同一订阅重新导入时保留最后一份可用源和旧链接，避免给仍有效的订阅打删除标记。
          const removed = previous.filter(
            old => !normalizedSubscriptions.some(sub => sub.id === old.id),
          )
          for (const old of removed) useApiStore.getState().removeSubscriptionSources(old.id)
          recordTombstones(
            removed.map(old => ({ id: subscriptionTombstoneId(old.id), deletedAt: Date.now() })),
          )
          set(state => {
            state.subscriptions = normalizedSubscriptions
            state.subscriptionsVersion += 1
          })

          await get().refreshAllSubscriptions()
        },

        initializeEnvSubscriptions: async () => {
          if (!INITIAL_CONFIG?.subscriptions) return
          await get().replaceSubscriptions(INITIAL_CONFIG.subscriptions)
        },

        clearSubscriptions: () => {
          refreshTokens.clear()
          const now = Date.now()
          for (const subscription of get().subscriptions) {
            useApiStore.getState().removeSubscriptionSources(subscription.id)
          }
          recordTombstones(
            get().subscriptions.map(s => ({ id: subscriptionTombstoneId(s.id), deletedAt: now })),
          )
          set(state => {
            state.subscriptions = []
            state.subscriptionsVersion += 1
          })
        },
      })),
      {
        name: accountKey('ouonnki-tv-subscription-store'),
        version: 1,
      },
    ),
    {
      name: 'SubscriptionStore',
    },
  ),
)
