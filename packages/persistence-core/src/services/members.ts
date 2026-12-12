import { MAX_PASSWORD_LENGTH } from '../auth/constants'
import { hashPassword, parsePasswordHash } from '../auth/password'
import { passwordFingerprint } from '../auth/session'
import {
  createEmptyUserState,
  MAX_STATE_BYTES,
  type SyncIdItem,
  type UserState,
} from '../domain/user-state'
import { StorageUnavailableError, type StorageAdapter } from '../storage/storage-adapter'
import type { ApiRequest, ApiResponse } from './api'

// 独立命名空间复用两个存储驱动的原子 CAS。登录只接受 admin 或服务器分配的 m_<uuid>。
const DIRECTORY_ID = '_oki_household_v1'
// 旧订阅用列表下标作标识。重排后同一位置可能指向其他源，禁止授权或沿用旧授权。
const LEGACY_SUBSCRIPTION_SOURCE = /^sub:.+:\d+$/
const MEMBER_ID = /^m_[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/
const USERNAME = /^[a-zA-Z0-9_\u3400-\u9fff-]{1,32}$/

export interface MemberUser {
  id: string
  role: 'member'
  username: string
  sourceIds: string[]
  blockedKeywords: string[]
}

interface StoredMember extends MemberUser {
  passwordHash: string
  sessionVersion: number
}

interface Directory {
  revision: number
  members: StoredMember[]
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(s => typeof s === 'string' && s.trim().length > 0)
}

function isStoredMember(value: unknown): value is StoredMember {
  return (
    isObject(value) &&
    typeof value.id === 'string' &&
    MEMBER_ID.test(value.id) &&
    value.role === 'member' &&
    typeof value.username === 'string' &&
    USERNAME.test(value.username) &&
    value.username.toLowerCase() !== 'admin' &&
    typeof value.passwordHash === 'string' &&
    !!parsePasswordHash(value.passwordHash) &&
    Number.isSafeInteger(value.sessionVersion) &&
    isList(value.sourceIds) &&
    isList(value.blockedKeywords)
  )
}

async function directory(storage: StorageAdapter): Promise<Directory> {
  const stored = await storage.getUserState(DIRECTORY_ID)
  if (!stored) return { revision: 0, members: [] }
  const members = stored.state.settings?.members
  if (
    !Array.isArray(members) ||
    !members.every(isStoredMember) ||
    new Set(members.map(m => m.id)).size !== members.length ||
    new Set(members.map(m => m.username.toLowerCase())).size !== members.length
  ) {
    throw new StorageUnavailableError('Invalid member directory')
  }
  return { revision: stored.revision, members: [...members] }
}

export async function memberByName(storage: StorageAdapter, username: string) {
  if (!USERNAME.test(username)) return undefined
  return (await directory(storage)).members.find(
    m => m.username.toLowerCase() === username.toLowerCase(),
  )
}

export async function memberById(storage: StorageAdapter, id: string) {
  if (!MEMBER_ID.test(id)) return undefined
  return (await directory(storage)).members.find(m => m.id === id)
}

export function memberFingerprint(member: StoredMember, adminHash: string) {
  return passwordFingerprint(
    JSON.stringify([member.id, member.sessionVersion, member.passwordHash, adminHash]),
  )
}

export function publicMember({ id, username, sourceIds, blockedKeywords }: MemberUser): MemberUser {
  return {
    id,
    role: 'member',
    username,
    blockedKeywords,
    sourceIds: sourceIds.filter(sourceId => !LEGACY_SUBSCRIPTION_SOURCE.test(sourceId)),
  }
}

async function enabledSources(storage: StorageAdapter) {
  const admin = await storage.getUserState('admin')
  return (admin?.state.videoSources ?? []).filter(
    source =>
      source.isEnabled === true &&
      !LEGACY_SUBSCRIPTION_SOURCE.test(source.id) &&
      typeof source.url === 'string' &&
      typeof source.name === 'string',
  )
}

export async function authorizedSources(storage: StorageAdapter, member: MemberUser) {
  if (!member.sourceIds.length) return []
  const allowed = new Set(member.sourceIds)
  return (await enabledSources(storage)).filter(source => allowed.has(source.id))
}

export async function sessionMember(storage: StorageAdapter, member: MemberUser) {
  const sources = await authorizedSources(storage, member)
  return { ...publicMember(member), sourceIds: sources.map(source => source.id) }
}

function invalid(message: string, code = 'INVALID_MEMBER', status = 400): ApiResponse {
  return { status, body: { code, message, retryable: false } }
}

function conflict(serverRevision: number): ApiResponse {
  return {
    status: 409,
    body: {
      code: 'REVISION_CONFLICT',
      message: '成员列表已更新，请刷新后重试',
      serverRevision,
      retryable: true,
    },
  }
}

/** 仅供已验证的管理员调用。对外响应始终使用公开字段白名单。 */
export async function manageMembers(
  storage: StorageAdapter,
  request: ApiRequest,
): Promise<ApiResponse> {
  const { revision, members } = await directory(storage)
  const sources = (await enabledSources(storage)).map(source => ({
    id: source.id,
    name: String(source.name),
  }))
  if (request.method === 'GET')
    return { status: 200, body: { revision, sources, members: members.map(publicMember) } }
  const body = request.body
  if (
    !isObject(body) ||
    typeof body.action !== 'string' ||
    !['create', 'update', 'delete'].includes(body.action)
  ) {
    return invalid('无效的成员管理操作')
  }
  if (!request.ifMatch || !/^\d+$/.test(request.ifMatch)) return invalid('请提供成员列表的版本号')
  if (Number(request.ifMatch) !== revision) return conflict(revision)
  const existing = body.action === 'create' ? undefined : members.find(m => m.id === body.id)
  if (body.action !== 'create' && !existing) return invalid('未找到成员', 'MEMBER_NOT_FOUND', 404)
  if (body.action === 'delete') {
    members.splice(members.indexOf(existing!), 1)
  } else {
    const username = typeof body.username === 'string' ? body.username.trim() : existing?.username
    if (!username || !USERNAME.test(username) || username.toLowerCase() === 'admin') {
      return invalid('账号限 1 到 32 个中文、英文字母、数字、下划线或短横线，不能使用 admin')
    }
    if (
      members.some(
        m => m.id !== existing?.id && m.username.toLowerCase() === username.toLowerCase(),
      )
    ) {
      return invalid('该账号已存在', 'USERNAME_TAKEN', 409)
    }
    const sourceIds =
      body.sourceIds === undefined
        ? existing
          ? publicMember(existing).sourceIds
          : []
        : body.sourceIds
    const keywords =
      body.blockedKeywords === undefined ? (existing?.blockedKeywords ?? []) : body.blockedKeywords
    if (
      !isList(sourceIds) ||
      !isList(keywords) ||
      keywords.length > 100 ||
      keywords.some(word => word.length > 100)
    ) {
      return invalid('请检查来源和屏蔽词，每个账号最多 100 个屏蔽词，每词最多 100 个字符')
    }
    if (body.sourceIds !== undefined && sourceIds.length) {
      if (sourceIds.some(id => LEGACY_SUBSCRIPTION_SOURCE.test(id))) {
        return invalid('旧版订阅源无法分配。请先刷新订阅并确认同步成功，再刷新成员列表。')
      }
      const available = new Set(sources.map(s => s.id))
      if (sourceIds.some(id => !available.has(id)))
        return invalid('仅能分配已同步且启用的视频源，请先同步后再试')
    }
    let passwordHash = existing?.passwordHash
    if (!existing || body.password !== undefined) {
      if (
        typeof body.password !== 'string' ||
        body.password.trim().length < 8 ||
        body.password.length > MAX_PASSWORD_LENGTH
      ) {
        return invalid(`密码长度需为 8 到 ${MAX_PASSWORD_LENGTH} 个字符`)
      }
      passwordHash = await hashPassword(body.password)
    }
    const account: StoredMember = {
      id: existing?.id ?? `m_${crypto.randomUUID()}`,
      role: 'member',
      username,
      sourceIds: [...new Set(sourceIds)],
      blockedKeywords: [...new Set(keywords.map(word => word.trim()))],
      passwordHash: passwordHash!,
      sessionVersion: (existing?.sessionVersion ?? 0) + 1,
    }
    if (existing) members[members.indexOf(existing)] = account
    else members.push(account)
  }
  const state = { ...createEmptyUserState(), settings: { members } }
  if (new TextEncoder().encode(JSON.stringify(state)).byteLength > MAX_STATE_BYTES) {
    return invalid('成员配置超出大小限制', 'PAYLOAD_TOO_LARGE', 413)
  }
  const result = await storage.compareAndSetUserState({
    userId: DIRECTORY_ID,
    expectedRevision: revision,
    state,
  })
  if (!result.ok) {
    if (result.reason === 'revision_conflict') return conflict(result.serverRevision)
    throw new StorageUnavailableError('Failed to save member directory')
  }
  if (body.action === 'delete' && existing) await storage.deleteUserState(existing.id)
  return {
    status: 200,
    body: { revision: result.revision, sources, members: members.map(publicMember) },
  }
}

/** 成员仅能保存自己的启停选择。每次读取时基于管理员当前启用的配置重新生成可用源。 */
export function memberState(
  state: UserState,
  member: MemberUser,
  sources: SyncIdItem[],
  mode: 'read' | 'write',
): UserState {
  const ids = new Set(sources.map(item => item.id))
  const prefs = new Map((state.videoSources ?? []).map(s => [s.id, s.isEnabled !== false]))
  const keywords = member.blockedKeywords.map(word => word.normalize('NFKC').toLowerCase())
  const allowed = (...values: unknown[]) =>
    !values.some(value => {
      if (typeof value !== 'string') return false
      const normalized = value.normalize('NFKC').toLowerCase()
      return keywords.some(word => normalized.includes(word))
    })
  return {
    ...state,
    subscriptions: [],
    videoSources: sources.map(source => ({
      ...(mode === 'read' ? source : { id: source.id }),
      isEnabled: prefs.get(source.id) ?? true,
    })),
    favorites: state.favorites.filter(item => {
      if (!isObject(item.media)) return false
      const media = item.media
      if (item.sourceType !== 'tmdb' && !ids.has(String(media.sourceCode))) return false
      return allowed(media.title, media.originalTitle, media.vodName, media.typeName)
    }),
    viewingHistory: state.viewingHistory.filter(
      item => ids.has(item.sourceCode) && allowed(item.title, item.episodeName),
    ),
    searchHistory: state.searchHistory.filter(item => allowed(item.content)),
    tombstones: state.tombstones?.filter(t => !t.id.startsWith('src:') && !t.id.startsWith('sub:')),
  }
}
