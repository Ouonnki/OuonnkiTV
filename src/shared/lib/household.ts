export interface MemberUser {
  id: string
  username: string
  role: 'member'
  sourceIds: string[]
  blockedKeywords: string[]
}

export type SyncUser = { id: 'admin'; role: 'admin' } | MemberUser

export const ACCOUNT_POINTER = 'ouonnki-tv-active-account'

function readPointer() {
  try {
    return localStorage.getItem(ACCOUNT_POINTER)
  } catch {
    return null
  }
}

// 页面生命周期内存储键固定。切换身份必须重载，旧请求及卸载回调只会写原账号。
const initialAccount = readPointer()
const partition = (id: string | null) => id === null || id === 'admin' ? '' : `oki:${encodeURIComponent(id)}:`
const prefix = partition(initialAccount)
let session: SyncUser | null = null
let changing = false

export function accountKey(key: string): string {
  return prefix + key
}

export function isMember(): boolean {
  return Boolean(initialAccount && initialAccount !== 'guest' && initialAccount !== 'admin')
}

export const needsAccountCheck = initialAccount !== null && initialAccount !== 'guest'
export const signedOutLocally = initialAccount === 'guest'
export const currentUser = () => session
export const switchingAccount = () => changing

export function parseSyncUser(raw: unknown): SyncUser | null {
  if (!raw || typeof raw !== 'object') return null
  const value = raw as Partial<MemberUser> | { id?: string; role?: string }
  if (value.id === 'admin' && value.role === 'admin') return { id: 'admin', role: 'admin' }
  if (value.role !== 'member' || typeof value.id !== 'string' || !value.id.startsWith('m_') ||
    !('username' in value) || typeof value.username !== 'string' || !Array.isArray(value.sourceIds) ||
    !Array.isArray(value.blockedKeywords) ||
    ![...value.sourceIds, ...value.blockedKeywords].every(item => typeof item === 'string')) return null
  return value as MemberUser
}

export function reloadAccount() {
  if (changing) return
  changing = true
  document.getElementById('root')?.setAttribute('hidden', '')
  window.location.replace('/settings/profile')
}

/** 返回 false 表示需要切换数据分区，新的页面会重新校验服务端会话。 */
export function selectAccount(user: SyncUser | null): boolean {
  const id = user?.id ?? 'guest'
  if (changing) return false
  if (readPointer() !== id) localStorage.setItem(ACCOUNT_POINTER, id)
  if (partition(id) !== prefix) {
    reloadAccount()
    return false
  }
  session = user
  return true
}

export function clearAccountSession() {
  session = null
}

export function blockedByMember(user: SyncUser | null, ...values: unknown[]): boolean {
  if (user?.role !== 'member' || !user.blockedKeywords.length) return false
  const text = values.filter(value => typeof value === 'string').join(' ').normalize('NFKC').toLowerCase()
  return user.blockedKeywords.some(word => word && text.includes(word.normalize('NFKC').toLowerCase()))
}

export function blockedContent(...values: unknown[]) {
  return blockedByMember(session, ...values)
}

/** 只处理影视条目，避免把元数据接口的地区名称、分类等当作作品过滤。 */
export function filterTmdbResponse<T>(data: T): T {
  if (session?.role !== 'member' || !session.blockedKeywords.length || !data || typeof data !== 'object') return data
  const visible = (item: Record<string, unknown>) =>
    !blockedContent(item.title, item.name, item.original_title, item.original_name)
  const result = data as Record<string, unknown>
  if (!visible(result)) throw new Error('该内容不在当前账号的可见范围内')
  for (const group of [result, result.recommendations, result.similar]) {
    if (group && typeof group === 'object' && 'results' in group && Array.isArray(group.results)) {
      group.results = group.results.filter(visible)
    }
  }
  return data
}
