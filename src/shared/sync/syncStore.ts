import { create } from 'zustand'
import { needsAccountCheck, type SyncUser } from '@/shared/lib/household'

/** 同步状态：
 * - idle：已启用且无待同步
 * - pending：本地有修改在队列/防抖中
 * - syncing：上传中
 * - error：网络或服务端错误，指数退避中
 * - conflict：冲突合并重试后仍冲突，等待用户处理
 * - paused：Session 过期，暂停上传，等待重新登录
 */
export type SyncStatus = 'idle' | 'pending' | 'syncing' | 'error' | 'conflict' | 'paused'

interface SyncState {
  user: SyncUser | null
  access: 'ready' | 'verifying' | 'locked'
  /** 服务端持久化已配置且可用 */
  configured: boolean
  /** 已登录并启用同步 */
  enabled: boolean
  status: SyncStatus
  serverRevision: number
  lastSyncAt: number | null
  pendingCount: number
  lastError: string | null
}

interface SyncActions {
  setBootInfo: (info: { configured: boolean }) => void
  setEnabled: (enabled: boolean) => void
  setStatus: (status: SyncStatus, error?: string | null) => void
  setRevision: (revision: number) => void
  markPending: () => void
  noteSuccess: () => void
  setPaused: (error: string) => void
  reset: () => void
}

export const useSyncStore = create<SyncState & SyncActions>()(set => ({
  user: null,
  access: needsAccountCheck ? 'verifying' : 'ready',
  configured: false,
  enabled: false,
  status: 'idle',
  serverRevision: 0,
  lastSyncAt: null,
  pendingCount: 0,
  lastError: null,

  setBootInfo: info => set({ configured: info.configured }),
  setEnabled: enabled =>
    set(enabled ? { enabled: true, status: 'idle', pendingCount: 0, lastError: null } : { enabled: false, status: 'idle', serverRevision: 0, pendingCount: 0, lastError: null }),
  setStatus: (status, error) => set({ status, ...(error !== undefined ? { lastError: error } : {}) }),
  setRevision: revision => set({ serverRevision: revision }),
  markPending: () => set(state => ({ status: state.status === 'paused' ? 'paused' : 'pending', pendingCount: state.pendingCount + 1 })),
  noteSuccess: () => set({ status: 'idle', pendingCount: 0, lastError: null, lastSyncAt: Date.now() }),
  setPaused: error => set(state => ({
    status: 'paused', lastError: error,
    access: state.user?.role === 'member' ? 'locked' : state.access,
  })),
  reset: () =>
    set({
      user: null,
      lastSyncAt: null,
      enabled: false,
      status: 'idle',
      serverRevision: 0,
      pendingCount: 0,
      lastError: null,
    }),
}))
