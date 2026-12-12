import { accountKey } from '@/shared/lib/household'
import { create } from 'zustand'
import { devtools, persist } from 'zustand/middleware'

/**
 * 删除墓碑：删除动作发生时立即记录，跨设备传播"这条被删了"。
 * 合并时条目时间戳晚于墓碑删除时间的胜出（删除后重新添加有效），否则被过滤。
 * 独立持久化——未登录/离线时的删除也不丢，之后登录一并同步。
 */

/** 墓碑保留期：超过后在上传与合并时剪枝 */
export const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000

export interface TombstoneEntry {
  /** `<scope>:<key>`，scope 前缀避免跨集合键冲突 */
  id: string
  /** 删除时间（epoch ms） */
  deletedAt: number
}

interface TombstoneState {
  tombstones: TombstoneEntry[]
}

interface TombstoneActions {
  /** 记录墓碑：同 id 取较新删除时间，幂等 */
  recordTombstones: (entries: TombstoneEntry[]) => void
  /** 丢弃超过保留期的墓碑，返回保留的条目 */
  pruneExpired: () => TombstoneEntry[]
  clearTombstones: () => void
}

type TombstoneStore = TombstoneState & TombstoneActions

export const useTombstoneStore = create<TombstoneStore>()(
  devtools(
    persist(
      (set, get) => ({
        tombstones: [],

        recordTombstones: entries => {
          if (entries.length === 0) return
          set(state => {
            const byId = new Map(state.tombstones.map(entry => [entry.id, entry]))
            const now = Date.now()
            for (const entry of entries) {
              const existing = byId.get(entry.id)
              if (!existing || entry.deletedAt > existing.deletedAt) {
                byId.set(entry.id, entry)
              }
            }
            // 顺手剪枝，防长期使用无限增长
            const cutoff = now - TOMBSTONE_TTL_MS
            return { tombstones: [...byId.values()].filter(entry => entry.deletedAt > cutoff) }
          })
        },

        pruneExpired: () => {
          const cutoff = Date.now() - TOMBSTONE_TTL_MS
          const kept = get().tombstones.filter(entry => entry.deletedAt > cutoff)
          if (kept.length !== get().tombstones.length) {
            set({ tombstones: kept })
          }
          return kept
        },

        clearTombstones: () => set({ tombstones: [] }),
      }),
      {
        name: accountKey('ouonnki-tv-sync-tombstones'),
        partialize: state => ({ tombstones: state.tombstones }),
      },
    ),
    {
      name: 'TombstoneStore',
    },
  ),
)

const SCOPE_FAVORITE = 'fav'
const SCOPE_HISTORY = 'hist'
const SCOPE_SEARCH = 'search'
const SCOPE_SOURCE = 'src'
const SCOPE_SUBSCRIPTION = 'sub'

export function favoriteTombstoneId(id: string): string {
  return `${SCOPE_FAVORITE}:${id}`
}

export function historyTombstoneId(key: string): string {
  return `${SCOPE_HISTORY}:${key}`
}

export function searchTombstoneId(content: string): string {
  return `${SCOPE_SEARCH}:${content}`
}

export function sourceTombstoneId(id: string): string {
  return `${SCOPE_SOURCE}:${id}`
}

export function subscriptionTombstoneId(id: string): string {
  return `${SCOPE_SUBSCRIPTION}:${id}`
}

/** 便捷记录：各集合删除动作在 store 内调用 */
export function recordTombstones(entries: TombstoneEntry[]): void {
  useTombstoneStore.getState().recordTombstones(entries)
}
