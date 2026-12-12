/**
 * 同步客户端：订阅七个数据 store（收藏/观看历史/搜索历史/设置/视频源/订阅/删除墓碑），local-first 后台上传。
 *
 * - 采集零侵入：store action 不感知同步，订阅变化组装 UserState 上传。
 * - 800ms 防抖合并连续修改；失败指数退避 1s→60s。
 * - PUT 带 If-Match revision；409 拉取合并重试一次，仍冲突停在 conflict。
 * - 401 暂停上传保留队列（paused），重新登录后恢复。
 * - visibilitychange 回前台拉取合并：只读端也能看到其他设备的更新（本地干净时）。
 */

import { useFavoritesStore } from '@/features/favorites/store/favoritesStore'
import { useApiStore } from '@/shared/store/apiStore'
import { useSearchStore } from '@/shared/store/searchStore'
import { useSettingStore } from '@/shared/store/settingStore'
import { useSubscriptionStore } from '@/shared/store/subscriptionStore'
import { useViewingHistoryStore } from '@/shared/store/viewingHistoryStore'

import { SYNC_SCHEMA_VERSION, type CoreUserState, mergeUserState } from './merge'
import { useSyncStore } from './syncStore'
import { useTombstoneStore } from './tombstoneStore'
import { restrictMemberState } from './memberState'
import {
  clearAccountSession, currentUser, isMember, needsAccountCheck, parseSyncUser,
  selectAccount, signedOutLocally, switchingAccount, type SyncUser,
} from '@/shared/lib/household'

const DEBOUNCE_MS = 800
const BACKOFF_BASE_MS = 1000
const BACKOFF_MAX_MS = 60_000

let subscriptions: Array<() => void> = []
let debounceTimer: ReturnType<typeof setTimeout> | null = null
let retryTimer: ReturnType<typeof setTimeout> | null = null
let retryAttempt = 0
/** 远端数据写回本地 store 期间不回环入队 */
let applyingRemote = false
let epoch = 0
let uploadingEpoch: number | null = null

function mergeWithServer(server: CoreUserState) {
  const local = buildUserState()
  const merged = mergeUserState(local, server, useSettingStore.getState().search.maxSearchHistoryCount)
  return restrictMemberState(merged, server, currentUser(), local)
}

interface ApiResult {
  status: number
  body: Record<string, unknown> | null
}

async function api(path: string, init?: RequestInit): Promise<ApiResult> {
  // 注意展开顺序：...init 若放在 headers 之后会整体覆盖 Content-Type，导致服务端按 text/plain 拒解析
  const { headers: initHeaders, ...rest } = init ?? {}
  try {
    const response = await fetch(`/api${path}`, {
      ...rest,
      headers: {
        'Content-Type': 'application/json',
        ...(path === '/sync' ? { 'X-Oki-User': currentUser()?.id ?? 'admin' } : {}),
        ...(initHeaders ?? {}),
      },
    })
    const text = await response.text()
    let body: Record<string, unknown> | null = null
    try {
      body = text ? (JSON.parse(text) as Record<string, unknown>) : null
    } catch {
      body = null
    }
    return { status: response.status, body }
  } catch {
    return { status: 0, body: null }
  }
}

function buildUserState(): CoreUserState {
  const setting = useSettingStore.getState()
  const api = useApiStore.getState()
  const subscription = useSubscriptionStore.getState()
  return {
    schemaVersion: SYNC_SCHEMA_VERSION,
    revision: useSyncStore.getState().serverRevision,
    updatedAt: new Date().toISOString(),
    favorites: useFavoritesStore.getState().favorites as CoreUserState['favorites'],
    viewingHistory: useViewingHistoryStore.getState().viewingHistory,
    searchHistory: useSearchStore.getState().searchHistory,
    settings: { network: setting.network, search: setting.search, playback: setting.playback, system: setting.system },
    settingsVersion: setting.settingsVersion,
    adFilteringEnabled: api.adFilteringEnabled,
    videoSources: api.videoAPIs,
    sourcesVersion: api.sourcesVersion,
    subscriptions: subscription.subscriptions,
    subscriptionsVersion: subscription.subscriptionsVersion,
    tombstones: useTombstoneStore.getState().pruneExpired(),
  }
}

/** 合并结果写回本地 store（不回环触发上传，也不递增各 store 版本计数） */
function applyRemoteState(merged: CoreUserState): void {
  applyingRemote = true
  try {
    useFavoritesStore.setState({ favorites: merged.favorites })
    useFavoritesStore.getState()._applyFilters()
    useViewingHistoryStore.setState({ viewingHistory: merged.viewingHistory })
    useSearchStore.setState({ searchHistory: merged.searchHistory })
    if (merged.settings) {
      useSettingStore.setState({
        network: merged.settings.network as never,
        search: merged.settings.search as never,
        playback: merged.settings.playback as never,
        system: merged.settings.system as never,
        settingsVersion: merged.settingsVersion ?? 0,
      })
    }
    useApiStore.setState({
      videoAPIs: merged.videoSources ?? [],
      adFilteringEnabled: merged.adFilteringEnabled ?? true,
      sourcesVersion: merged.sourcesVersion ?? 0,
    })
    useSubscriptionStore.setState({
      subscriptions: merged.subscriptions ?? [],
      subscriptionsVersion: merged.subscriptionsVersion ?? 0,
    })
    useTombstoneStore.setState({ tombstones: merged.tombstones ?? [] })
  } finally {
    applyingRemote = false
  }
}

/** 本地与服务端在同步范围内是否内容一致（决定对齐 revision 还是合并上传） */
function contentEquals(local: CoreUserState, server: CoreUserState): boolean {
  return (
    JSON.stringify(local.favorites) === JSON.stringify(server.favorites)
    && JSON.stringify(local.viewingHistory) === JSON.stringify(server.viewingHistory)
    && JSON.stringify(local.searchHistory) === JSON.stringify(server.searchHistory)
    && JSON.stringify(local.settings ?? null) === JSON.stringify(server.settings ?? null)
    && local.settingsVersion === server.settingsVersion
    && local.adFilteringEnabled === server.adFilteringEnabled
    && JSON.stringify(local.videoSources ?? []) === JSON.stringify(server.videoSources ?? [])
    && local.sourcesVersion === server.sourcesVersion
    && JSON.stringify(local.subscriptions ?? []) === JSON.stringify(server.subscriptions ?? [])
    && local.subscriptionsVersion === server.subscriptionsVersion
    && JSON.stringify(local.tombstones ?? []) === JSON.stringify(server.tombstones ?? [])
  )
}

async function upload(): Promise<void> {
  const syncStore = useSyncStore.getState()
  if (!syncStore.enabled || switchingAccount() || syncStore.status === 'paused' || uploadingEpoch === epoch) return
  const run = epoch
  uploadingEpoch = run
  useSyncStore.setState({ status: 'syncing' })

  try {
    const response = await api('/sync', {
      method: 'PUT',
      headers: { 'If-Match': String(syncStore.serverRevision) },
      body: JSON.stringify(buildUserState()),
    })
    if (run === epoch && !switchingAccount()) await handleUploadResponse(response, syncStore.pendingCount)
  } finally {
    if (uploadingEpoch === run) uploadingEpoch = null
  }
}

function confirmUpload(revision: number, sentCount: number) {
  retryAttempt = 0
  if (retryTimer) clearTimeout(retryTimer)
  retryTimer = null
  const sync = useSyncStore.getState()
  sync.setRevision(revision)
  // 网络响应只能确认本次提交的快照，期间的新修改仍要排队并使用新 revision。
  const pendingCount = sync.pendingCount - sentCount
  if (pendingCount <= 0) {
    sync.noteSuccess()
    return
  }
  useSyncStore.setState({ pendingCount, status: 'pending', lastSyncAt: Date.now(), lastError: null })
  if (!debounceTimer) scheduleUpload()
}

async function handleUploadResponse(response: ApiResult, sentCount: number): Promise<void> {
  const sync = useSyncStore.getState()

  if (response.status === 200 && response.body) {
    confirmUpload(Number(response.body.revision), sentCount)
    return
  }

  if (response.status === 401) {
    sync.setPaused('登录已过期，请重新登录')
    return
  }

  if (response.status === 409) {
    await resolveConflict()
    return
  }

  if (response.status === 413) {
    // 数据超限：重试无意义，停在 error 并提示
    sync.setStatus('error', (response.body?.message as string) ?? '状态数据超过大小上限')
    return
  }

  if (response.status === 428) {
    sync.setStatus('error', '服务端数据版本不兼容，请升级应用或导出备份')
    return
  }

  // 网络错误或其他失败：指数退避重试
  sync.setStatus('error', '同步失败，稍后自动重试')
  scheduleRetry()
}

/** 409 冲突：拉取服务端 → 合并 → 写回本地 → 重试一次 */
async function resolveConflict(): Promise<void> {
  const run = epoch
  const sync = useSyncStore.getState()
  const serverResponse = await api('/sync')
  if (run !== epoch || switchingAccount()) return
  if (serverResponse.status === 401) {
    sync.setPaused('登录已过期，请重新登录')
    return
  }
  if (serverResponse.status !== 200 || !serverResponse.body) {
    sync.setStatus('error', '冲突处理失败，稍后自动重试')
    scheduleRetry()
    return
  }
  const serverState = serverResponse.body.empty ? null : serverResponse.body.state as unknown as CoreUserState
  if (serverState) applyRemoteState(mergeWithServer(serverState))
  const revision = serverState?.revision ?? 0
  sync.setRevision(revision)
  const sentCount = useSyncStore.getState().pendingCount

  const retry = await api('/sync', {
    method: 'PUT',
    headers: { 'If-Match': String(revision) },
    body: JSON.stringify(buildUserState()),
  })
  if (run !== epoch || switchingAccount()) return
  if (retry.status === 200 && retry.body) {
    confirmUpload(Number(retry.body.revision), sentCount)
    return
  }
  if (retry.status === 401) {
    useSyncStore.getState().setPaused('登录已过期，请重新登录')
    return
  }
  // 二次仍冲突：不再自动重试，等用户手动处理
  useSyncStore.getState().setStatus('conflict', '多设备修改冲突，请重试同步或刷新页面')
}

function scheduleRetry(): void {
  if (retryTimer) clearTimeout(retryTimer)
  const delay = Math.min(BACKOFF_BASE_MS * 2 ** retryAttempt, BACKOFF_MAX_MS)
  retryAttempt += 1
  retryTimer = setTimeout(() => {
    retryTimer = null
    if (useSyncStore.getState().enabled && useSyncStore.getState().status !== 'paused') {
      if (!subscriptions.length) void startSyncSession()
      else void upload()
    }
  }, delay)
}

function enqueue(): void {
  const sync = useSyncStore.getState()
  if (!sync.enabled || applyingRemote) return
  sync.markPending()
  scheduleUpload()
}

function scheduleUpload() {
  if (debounceTimer) clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    debounceTimer = null
    void upload()
  }, DEBOUNCE_MS)
}

function subscribeStores(): void {
  if (subscriptions.length > 0) return
  subscriptions = [
    useFavoritesStore.subscribe(() => enqueue()),
    useViewingHistoryStore.subscribe(() => enqueue()),
    useSearchStore.subscribe(() => enqueue()),
    useSettingStore.subscribe(() => enqueue()),
    useApiStore.subscribe(() => enqueue()),
    useSubscriptionStore.subscribe(() => enqueue()),
    useTombstoneStore.subscribe(() => enqueue()),
  ]
}

function clearTimers(): void {
  if (debounceTimer) clearTimeout(debounceTimer)
  if (retryTimer) clearTimeout(retryTimer)
  debounceTimer = null
  retryTimer = null
  retryAttempt = 0
}

/** 登录成功后开启同步会话：拉取 → 合并 → 上传 → 订阅本地变化 */
export async function startSyncSession(user?: SyncUser): Promise<void> {
  const sync = useSyncStore.getState()
  if (!sync.configured || switchingAccount()) return
  if (user && !selectAccount(user)) return
  const run = ++epoch
  useSyncStore.setState({ user: currentUser() })
  clearTimers()
  useSyncStore.getState().setEnabled(true)

  const serverResponse = await api('/sync')
  if (run !== epoch || switchingAccount()) return
  if (serverResponse.status === 401) {
    useSyncStore.getState().setPaused('登录已过期，请重新登录')
    return
  }
  if (serverResponse.status !== 200 || !serverResponse.body) {
    useSyncStore.getState().setStatus('error', '同步服务暂时不可用')
    scheduleRetry()
    return
  }

  subscribeStores()
  attachVisibilityPull()
  useSyncStore.setState({ access: 'ready' })

  if (serverResponse.body.empty) {
    // 服务端为空：上传本地初始状态
    useSyncStore.getState().setRevision(0)
    await upload()
    return
  }

  const serverState = serverResponse.body.state as unknown as CoreUserState
  const localState = buildUserState()
  if (!isMember() && contentEquals(localState, serverState)) {
    // 本地与服务端一致：无需合并回写，直接对齐 revision
    useSyncStore.getState().setRevision(serverState.revision)
    useSyncStore.getState().noteSuccess()
    return
  }
  const merged = mergeWithServer(serverState)
  applyRemoteState(merged)
  useSyncStore.getState().setRevision(serverState.revision)
  if (isMember() && contentEquals(merged, serverState)) useSyncStore.getState().noteSuccess()
  else await upload()
}

/** 退出登录：停订阅、清计时器、回到未启用状态（本地数据不动） */
export function stopSyncSession(): void {
  epoch++
  clearAccountSession()
  clearTimers()
  subscriptions.forEach(unsubscribe => unsubscribe())
  subscriptions = []
  detachVisibilityPull()
  useSyncStore.getState().reset()
}

let visibilityListener: (() => void) | null = null

/** 回前台拉取合并：长期开着的标签页无本地修改时也能看到其他设备的更新 */
function attachVisibilityPull(): void {
  if (visibilityListener) return
  visibilityListener = () => {
    if (document.visibilityState !== 'visible') return
    const sync = useSyncStore.getState()
    // 本地有未上传修改时不拉取，让防抖上传流程先推送（409 路径顺带合并）
    if (!sync.enabled || sync.status === 'paused' || sync.pendingCount > 0 || sync.status === 'syncing') return
    void pullRemote()
  }
  document.addEventListener('visibilitychange', visibilityListener)
}

function detachVisibilityPull(): void {
  if (!visibilityListener) return
  document.removeEventListener('visibilitychange', visibilityListener)
  visibilityListener = null
}

/** 拉取服务端并合并：revision 相同直接返回；失败静默（不打扰用户），仅 401 提示重新登录 */
async function pullRemote(): Promise<void> {
  const run = epoch
  const response = await api('/sync')
  if (run !== epoch || switchingAccount()) return
  if (response.status === 401) {
    useSyncStore.getState().setPaused('登录已过期，请重新登录')
    return
  }
  if (response.status !== 200 || !response.body || response.body.empty) return
  const serverRevision = Number(response.body.revision)
  if (Number.isNaN(serverRevision) || (!isMember() && serverRevision === useSyncStore.getState().serverRevision)) return

  const serverState = response.body.state as unknown as CoreUserState
  const merged = mergeWithServer(serverState)
  applyRemoteState(merged)
  useSyncStore.getState().setRevision(serverRevision)
  if (!contentEquals(merged, serverState)) {
    // 合并产生了服务端没有的条目（对端从未见过本端的新增）：推送合并结果
    await upload()
  } else {
    useSyncStore.getState().noteSuccess()
  }
}

/** 同步不可用时仍能使用本地模式，但只有明确确认的本地访客可在离线外壳查看记录。 */
export async function initSync(): Promise<'local' | 'authenticated' | 'unknown'> {
  const run = epoch
  try {
    return await initialize(run)
  } finally {
    if (!switchingAccount() && useSyncStore.getState().access === 'verifying') {
      useSyncStore.setState({ access: 'locked' })
    }
  }
}

async function initialize(run: number): Promise<'local' | 'authenticated' | 'unknown'> {
  const response = await api('/storage-status')
  if (run !== epoch || switchingAccount()) return 'unknown'
  const configured =
    response.status === 200 &&
    response.body?.configured === true &&
    response.body?.available === true
  useSyncStore.getState().setBootInfo({ configured })

  if (!configured) {
    return response.status === 200 && response.body?.configured === false ? 'local' : 'unknown'
  }
  // 退出时若网络不可用，不能让旧 Cookie 重新接管本机访客的记录。
  if (signedOutLocally) return 'local'
  const session = await api('/auth/session')
  if (run !== epoch || switchingAccount()) return 'unknown'
  if (session.status === 200 && session.body?.authenticated === true) {
    const user = parseSyncUser(session.body.user)
    if (!user) return 'unknown'
    await startSyncSession(user)
    return 'authenticated'
  }
  if (needsAccountCheck) return 'unknown'
  return session.status === 200 && session.body?.authenticated === false ? 'local' : 'unknown'
}

/** 恢复联网后重试网络中断的上传，保留现有认证过期、冲突和数据超限处理。 */
export function resumeSyncOnReconnect(): void {
  const sync = useSyncStore.getState()
  if (!sync.enabled) return
  if (sync.status === 'error' && retryTimer) {
    clearTimers()
    // 首次拉取失败时还没有建立订阅，先完成合并，不能直接提交本地快照。
    if (!subscriptions.length) void startSyncSession()
    else void upload()
  } else if (sync.status === 'idle' && !sync.pendingCount) {
    void pullRemote()
  }
}

/** 手动重试（设置页按钮） */
export function retrySyncNow(): void {
  const sync = useSyncStore.getState()
  if (!sync.enabled) return
  retryAttempt = 0
  if (!subscriptions.length) void startSyncSession()
  else void upload()
}
