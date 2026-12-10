/**
 * 核心数据 UserState 域模型与 Schema 校验。
 *
 * 平台无关：仅依赖标准 Web 类型。条目类型只约束同步所需的结构化字段，
 * media 快照等其余字段按透传存储，客户端持有各自的完整类型定义。
 */

export const CURRENT_SCHEMA_VERSION = 1

/** 服务端状态文档大小上限（字节） */
export const MAX_STATE_BYTES = 2 * 1024 * 1024

/** 校验错误码 */
export type UserStateValidationCode = 'UNSUPPORTED_SCHEMA_VERSION' | 'INVALID_STATE_SCHEMA'

export interface UserStateValidationResult {
  ok: boolean
  code?: UserStateValidationCode
  message?: string
}

/** 收藏条目：稳定 ID + 时间戳为同步合并所需，其余字段透传 */
export interface SyncFavoriteItem {
  id: string
  addedAt: number
  updatedAt: number
  [key: string]: unknown
}

/** 观看历史条目：进度合并按稳定键 + 较新 timestamp 胜出 */
export interface SyncHistoryItem {
  recordType: 'cms' | 'tmdb'
  title: string
  episodeIndex: number
  sourceCode: string
  vodId: string
  timestamp: number
  playbackPosition: number
  duration: number
  [key: string]: unknown
}

/** 搜索历史条目 */
export interface SyncSearchHistoryItem {
  id: string
  content: string
  createdAt: number
  updatedAt: number
  [key: string]: unknown
}

/** 视频/订阅类条目：稳定 id 为并集合并所需，其余字段透传 */
export interface SyncIdItem {
  id: string
  [key: string]: unknown
}

/** 删除墓碑条目：id 为 `<scope>:<key>`，deletedAt 为 epoch ms */
export interface SyncTombstoneItem {
  id: string
  deletedAt: number
  [key: string]: unknown
}

/** 核心数据 UserState：收藏 + 观看历史/进度 + 搜索历史 + 设置/视频源/订阅（全量范围，新字段 optional 向前兼容） */
export interface UserState {
  schemaVersion: number
  revision: number
  updatedAt: string
  favorites: SyncFavoriteItem[]
  viewingHistory: SyncHistoryItem[]
  searchHistory: SyncSearchHistoryItem[]
  /** 设置快照：整体按 settingsVersion 决胜，结构由客户端持有 */
  settings?: Record<string, unknown>
  /** 广告过滤开关（apiStore 域，随 sourcesVersion 决胜） */
  adFilteringEnabled?: boolean
  videoSources?: SyncIdItem[]
  subscriptions?: SyncIdItem[]
  /** 删除墓碑：`<scope>:<key>` + 删除时间，客户端合并时按时间戳过滤条目 */
  tombstones?: SyncTombstoneItem[]
  /** 三类扩展数据的变更计数（客户端 store 递增，同步回写不递增） */
  settingsVersion?: number
  sourcesVersion?: number
  subscriptionsVersion?: number
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function requireNumber(obj: Record<string, unknown>, field: string, errors: string[]): void {
  const value = obj[field]
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    errors.push(field)
  }
}

function requireString(obj: Record<string, unknown>, field: string, errors: string[]): void {
  if (typeof obj[field] !== 'string') {
    errors.push(field)
  }
}

function validateFavoriteItem(item: unknown, errors: string[]): void {
  if (!isPlainObject(item)) {
    errors.push('favorites[]')
    return
  }
  requireString(item, 'id', errors)
  requireNumber(item, 'addedAt', errors)
  requireNumber(item, 'updatedAt', errors)
}

function validateHistoryItem(item: unknown, errors: string[]): void {
  if (!isPlainObject(item)) {
    errors.push('viewingHistory[]')
    return
  }
  if (item.recordType !== 'cms' && item.recordType !== 'tmdb') {
    errors.push('viewingHistory[].recordType')
  }
  requireString(item, 'title', errors)
  requireNumber(item, 'episodeIndex', errors)
  requireString(item, 'sourceCode', errors)
  requireString(item, 'vodId', errors)
  requireNumber(item, 'timestamp', errors)
  requireNumber(item, 'playbackPosition', errors)
  requireNumber(item, 'duration', errors)
}

function validateSearchHistoryItem(item: unknown, errors: string[]): void {
  if (!isPlainObject(item)) {
    errors.push('searchHistory[]')
    return
  }
  requireString(item, 'id', errors)
  requireString(item, 'content', errors)
  requireNumber(item, 'createdAt', errors)
  requireNumber(item, 'updatedAt', errors)
}

function validateIdItem(item: unknown, field: string, errors: string[]): void {
  if (!isPlainObject(item) || typeof item.id !== 'string') {
    errors.push(`${field}[]`)
  }
}

/** optional 数组字段：缺省不校验（旧客户端不传），传了必须是合法条目数组 */
function validateOptionalIdArray(
  input: Record<string, unknown>,
  field: 'videoSources' | 'subscriptions',
  errors: string[],
): void {
  if (input[field] === undefined) return
  if (!Array.isArray(input[field])) {
    errors.push(field)
    return
  }
  for (const item of input[field] as unknown[]) validateIdItem(item, field, errors)
}

/** optional 版本计数字段：缺省不校验，传了必须是非负整数 */
function validateOptionalVersion(
  input: Record<string, unknown>,
  field: 'settingsVersion' | 'sourcesVersion' | 'subscriptionsVersion',
  errors: string[],
): void {
  const value = input[field]
  if (value === undefined) return
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    errors.push(field)
  }
}

/**
 * 校验核心数据 UserState。
 * - schemaVersion 与当前版本不一致 → UNSUPPORTED_SCHEMA_VERSION
 * - 字段缺失或类型错误 → INVALID_STATE_SCHEMA（message 列出非法字段）
 */
export function validateUserState(input: unknown): UserStateValidationResult {
  if (!isPlainObject(input)) {
    return { ok: false, code: 'INVALID_STATE_SCHEMA', message: 'state must be an object' }
  }

  if (typeof input.schemaVersion !== 'number') {
    return { ok: false, code: 'INVALID_STATE_SCHEMA', message: 'schemaVersion must be a number' }
  }
  if (input.schemaVersion !== CURRENT_SCHEMA_VERSION) {
    return {
      ok: false,
      code: 'UNSUPPORTED_SCHEMA_VERSION',
      message: `state schemaVersion ${String(input.schemaVersion)} is not supported (expected ${CURRENT_SCHEMA_VERSION})`,
    }
  }

  const errors: string[] = []
  if (typeof input.revision !== 'number' || !Number.isInteger(input.revision) || input.revision < 0) {
    errors.push('revision')
  }
  if (typeof input.updatedAt !== 'string') {
    errors.push('updatedAt')
  }
  if (!Array.isArray(input.favorites)) {
    errors.push('favorites')
  } else {
    for (const item of input.favorites) validateFavoriteItem(item, errors)
  }
  if (!Array.isArray(input.viewingHistory)) {
    errors.push('viewingHistory')
  } else {
    for (const item of input.viewingHistory) validateHistoryItem(item, errors)
  }
  if (!Array.isArray(input.searchHistory)) {
    errors.push('searchHistory')
  } else {
    for (const item of input.searchHistory) validateSearchHistoryItem(item, errors)
  }
  if (input.settings !== undefined && !isPlainObject(input.settings)) {
    errors.push('settings')
  }
  if (input.adFilteringEnabled !== undefined && typeof input.adFilteringEnabled !== 'boolean') {
    errors.push('adFilteringEnabled')
  }
  validateOptionalIdArray(input, 'videoSources', errors)
  validateOptionalIdArray(input, 'subscriptions', errors)
  if (input.tombstones !== undefined) {
    if (!Array.isArray(input.tombstones)) {
      errors.push('tombstones')
    } else {
      for (const item of input.tombstones) {
        if (!isPlainObject(item) || typeof item.id !== 'string') {
          errors.push('tombstones[]')
        } else if (typeof item.deletedAt !== 'number' || !Number.isFinite(item.deletedAt)) {
          errors.push('tombstones[].deletedAt')
        }
      }
    }
  }
  validateOptionalVersion(input, 'settingsVersion', errors)
  validateOptionalVersion(input, 'sourcesVersion', errors)
  validateOptionalVersion(input, 'subscriptionsVersion', errors)

  if (errors.length > 0) {
    return { ok: false, code: 'INVALID_STATE_SCHEMA', message: `invalid fields: ${errors.join(', ')}` }
  }

  return { ok: true }
}

/** 构造空 UserState（服务端首次写入/客户端首传时使用） */
export function createEmptyUserState(revision = 0): UserState {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    revision,
    updatedAt: new Date().toISOString(),
    favorites: [],
    viewingHistory: [],
    searchHistory: [],
  }
}
