import type { UserState } from '../domain/user-state'

/** 存储层不可用（损坏、IO 故障等），对应错误码 STORAGE_UNAVAILABLE */
export class StorageUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'StorageUnavailableError'
  }
}

export interface StoredUserState {
  userId: string
  revision: number
  updatedAt: string
  state: UserState
}

export type CompareAndSetResult =
  | { ok: true; revision: number; updatedAt: string }
  | { ok: false; reason: 'revision_conflict'; serverRevision: number }
  | { ok: false; reason: 'storage_unavailable' }

export interface StorageAdapter {
  /** 未配置时也可报告驱动，不需要访问存储。 */
  readonly driver?: string
  getUserState(userId: string): Promise<StoredUserState | null>
  compareAndSetUserState(input: {
    userId: string
    expectedRevision: number
    state: UserState
  }): Promise<CompareAndSetResult>
  deleteUserState(userId: string): Promise<void>
  healthCheck(): Promise<{ available: boolean; driver: string; message?: string }>
}
