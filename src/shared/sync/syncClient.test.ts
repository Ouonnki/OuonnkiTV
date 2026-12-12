import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useFavoritesStore } from '@/features/favorites/store/favoritesStore'
import { useSearchStore } from '@/shared/store/searchStore'
import { useViewingHistoryStore } from '@/shared/store/viewingHistoryStore'

import { FavoriteWatchStatus } from '@/features/favorites/types/favorites'

import { SYNC_SCHEMA_VERSION } from './merge'
import { initSync, resumeSyncOnReconnect, retrySyncNow, startSyncSession, stopSyncSession } from './syncClient'
import { useSyncStore } from './syncStore'
import { useTombstoneStore } from './tombstoneStore'

/** fetch mock：按序返回，未命中默认 404 */
let fetchQueue: Array<{ status: number; body: unknown }> = []
const fetchCalls: string[] = []

function queueFetch(...responses: Array<{ status: number; body: unknown }>): void {
  fetchQueue.push(...responses)
}

function lastRequest(): { method: string; url: string; headers: Record<string, string>; body: unknown } {
  return JSON.parse(fetchCalls[fetchCalls.length - 1])
}

globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input)
  const method = (init?.method ?? 'GET').toUpperCase()
  fetchCalls.push(JSON.stringify({ method, url, headers: init?.headers ?? {}, body: init?.body }))
  const response = fetchQueue.shift() ?? { status: 404, body: { code: 'NOT_FOUND' } }
  if (response.status === 0) {
    throw new TypeError('network down')
  }
  return new Response(JSON.stringify(response.body), {
    status: response.status,
    headers: { 'Content-Type': 'application/json' },
  })
})

function emptyServerBody() {
  return { empty: true, schemaVersion: SYNC_SCHEMA_VERSION, revision: 0 }
}

function favorite() {
  return {
    id: 'tmdb_movie_1',
    addedAt: 100,
    updatedAt: 100,
    sourceType: 'tmdb',
    watchStatus: FavoriteWatchStatus.NOT_WATCHED,
    tags: [],
    media: { id: 1, mediaType: 'movie', title: 't', originalTitle: 't', posterPath: null, backdropPath: null, releaseDate: '2026', voteAverage: 8 },
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  fetchQueue = []
  fetchCalls.length = 0
  useSyncStore.getState().reset()
  useSyncStore.getState().setBootInfo({ configured: true })
  useTombstoneStore.setState({ tombstones: [] })
})

afterEach(() => {
  stopSyncSession()
  vi.useRealTimers()
})

describe('initSync', () => {
  it('stays local mode when storage-status says unconfigured', async () => {
    queueFetch({ status: 200, body: { mode: 'local', configured: false, available: false, driver: 'file' } })
    expect(await initSync()).toBe('local')
    expect(useSyncStore.getState().configured).toBe(false)
    expect(useSyncStore.getState().enabled).toBe(false)
  })

  it('keeps local mode on network failure', async () => {
    queueFetch({ status: 0, body: null })
    expect(await initSync()).toBe('unknown')
    expect(useSyncStore.getState().configured).toBe(false)
    expect(useSyncStore.getState().enabled).toBe(false)
  })

  it('resumes sync when an existing session is authenticated', async () => {
    queueFetch(
      { status: 200, body: { mode: 'server', configured: true, available: true, driver: 'file' } },
      { status: 200, body: { authenticated: true, user: { id: 'admin', role: 'admin' } } },
      { status: 200, body: emptyServerBody() },
      { status: 200, body: { revision: 1, updatedAt: 'now' } },
    )
    expect(await initSync()).toBe('authenticated')
    expect(useSyncStore.getState().enabled).toBe(true)
    expect(useSyncStore.getState().serverRevision).toBe(1)
  })

  it('确认未登录的访客使用本地记录，鉴权接口异常时不允许离线展示', async () => {
    const server = { status: 200, body: { configured: true, available: true } }
    queueFetch(server, { status: 200, body: { authenticated: false } })
    expect(await initSync()).toBe('local')
    queueFetch(server, { status: 503, body: { authenticated: false } })
    expect(await initSync()).toBe('unknown')
  })

  it('首次拉取中断时，联网后重新拉取再上传并恢复订阅', async () => {
    queueFetch({ status: 0, body: null })
    await startSyncSession()
    expect(useSyncStore.getState().status).toBe('error')
    queueFetch(
      { status: 200, body: emptyServerBody() },
      { status: 200, body: { revision: 1 } },
      { status: 200, body: { revision: 2 } },
    )
    resumeSyncOnReconnect()
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchCalls.map(call => JSON.parse(call).method)).toEqual(['GET', 'GET', 'PUT'])
    useViewingHistoryStore.getState().clearViewingHistory()
    await vi.advanceTimersByTimeAsync(1100)
    expect(useSyncStore.getState().serverRevision).toBe(2)
    expect(fetchCalls).toHaveLength(4)
  })
})

describe('startSyncSession', () => {
  it('uploads local state when server is empty', async () => {
    useFavoritesStore.setState({ favorites: [favorite() as never] })
    queueFetch({ status: 200, body: emptyServerBody() }, { status: 200, body: { revision: 1, updatedAt: 'now' } })
    await startSyncSession()
    const request = lastRequest()
    expect(request.method).toBe('PUT')
    expect(request.headers['If-Match']).toBe('0')
    expect(useSyncStore.getState().serverRevision).toBe(1)
    expect(useSyncStore.getState().status).toBe('idle')
  })

  it('sends Content-Type application/json on uploads (express.json only parses json)', async () => {
    useFavoritesStore.setState({ favorites: [favorite() as never] })
    queueFetch({ status: 200, body: emptyServerBody() }, { status: 200, body: { revision: 1, updatedAt: 'now' } })
    await startSyncSession()
    const request = lastRequest()
    // 回归：展开顺序错误曾让 init.headers 覆盖 Content-Type，服务端按 text/plain 拒解析请求体
    expect(request.headers['Content-Type']).toBe('application/json')
    expect(request.body).toContain('"schemaVersion":1')
  })

  it('merges server state into local stores when both sides have data', async () => {
    queueFetch({
      status: 200,
      body: {
        empty: false,
        schemaVersion: SYNC_SCHEMA_VERSION,
        revision: 7,
        updatedAt: 'now',
        state: {
          schemaVersion: SYNC_SCHEMA_VERSION,
          revision: 7,
          updatedAt: 'now',
          favorites: [favorite()],
          viewingHistory: [],
          searchHistory: [{ id: 'q1', content: 'hello', createdAt: 1, updatedAt: 1 }],
        },
      },
    })
    queueFetch({ status: 200, body: { revision: 8, updatedAt: 'now' } })
    await startSyncSession()

    expect(useFavoritesStore.getState().favorites).toHaveLength(1)
    expect(useSearchStore.getState().searchHistory.map(item => item.content)).toEqual(['hello'])
    expect(useSyncStore.getState().serverRevision).toBe(8)
  })

  it('pauses and keeps queue when server returns 401', async () => {
    queueFetch({ status: 401, body: { code: 'AUTH_REQUIRED' } })
    await startSyncSession()
    expect(useSyncStore.getState().status).toBe('paused')
  })

  it('uploads tombstones recorded by delete actions', async () => {
    useFavoritesStore.setState({ favorites: [favorite() as never] })
    queueFetch({ status: 200, body: emptyServerBody() }, { status: 200, body: { revision: 1, updatedAt: 'now' } })
    await startSyncSession()
    fetchQueue.length = 0
    queueFetch({ status: 200, body: { revision: 2, updatedAt: 'now' } })

    useFavoritesStore.getState().removeFavorite('tmdb_movie_1')
    await vi.advanceTimersByTimeAsync(810)

    const request = lastRequest()
    expect(request.method).toBe('PUT')
    expect(String(request.body)).toContain('fav:tmdb_movie_1')
  })

  it('filters resurrected server items via merged tombstones and persists them locally', async () => {
    // 本机曾删除该收藏（墓碑在本地），服务端还留着旧设备上传的同一条
    useFavoritesStore.setState({ favorites: [] })
    useTombstoneStore.setState({
      tombstones: [{ id: 'fav:tmdb_movie_1', deletedAt: Date.now() - 1000 }],
    })
    const olderUpdatedAt = Date.now() - 2000
    queueFetch(
      {
        status: 200,
        body: {
          empty: false,
          schemaVersion: SYNC_SCHEMA_VERSION,
          revision: 7,
          updatedAt: 'now',
          state: {
            schemaVersion: SYNC_SCHEMA_VERSION,
            revision: 7,
            updatedAt: 'now',
            favorites: [{ ...favorite(), updatedAt: olderUpdatedAt }],
            viewingHistory: [],
            searchHistory: [],
          },
        },
      },
      { status: 200, body: { revision: 8, updatedAt: 'now' } },
    )
    await startSyncSession()

    expect(useFavoritesStore.getState().favorites).toHaveLength(0)
    expect(useTombstoneStore.getState().tombstones.map(entry => entry.id)).toEqual(['fav:tmdb_movie_1'])
    expect(useSyncStore.getState().serverRevision).toBe(8)
    // 合并结果回传服务端，墓碑随之传播给其他设备
    expect(String(lastRequest().body)).toContain('fav:tmdb_movie_1')
  })
})

describe('visibilitychange pull', () => {
  beforeEach(async () => {
    queueFetch({ status: 200, body: emptyServerBody() }, { status: 200, body: { revision: 1, updatedAt: 'now' } })
    await startSyncSession()
  })

  it('pulls and merges server updates when tab becomes visible', async () => {
    // 本地先有一条收藏（会话建立前 seed，避免订阅触发 pending 而跳过拉取）
    stopSyncSession()
    useSyncStore.getState().reset()
    useSyncStore.getState().setBootInfo({ configured: true })
    fetchQueue.length = 0
    fetchCalls.length = 0
    useFavoritesStore.setState({ favorites: [favorite() as never] })
    queueFetch({ status: 200, body: emptyServerBody() }, { status: 200, body: { revision: 1, updatedAt: 'now' } })
    await startSyncSession()
    fetchQueue.length = 0
    fetchCalls.length = 0

    queueFetch({
      status: 200,
      body: {
        empty: false,
        schemaVersion: SYNC_SCHEMA_VERSION,
        revision: 2,
        updatedAt: 'now',
        state: {
          schemaVersion: SYNC_SCHEMA_VERSION,
          revision: 2,
          updatedAt: 'now',
          favorites: [{ ...favorite(), id: 'tmdb_movie_remote' }],
          viewingHistory: [],
          searchHistory: [],
        },
      },
    })
    // 合并结果含服务端没有的本地条目 → 需要推送上传
    queueFetch({ status: 200, body: { revision: 3, updatedAt: 'now' } })

    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(50)

    expect(useSyncStore.getState().serverRevision).toBe(3)
    const ids = useFavoritesStore.getState().favorites.map(f => f.id).sort()
    expect(ids).toEqual(['tmdb_movie_1', 'tmdb_movie_remote'])
    expect(useSyncStore.getState().status).toBe('idle')
  })

  it('skips pull while local changes are pending upload', async () => {
    fetchQueue.length = 0
    fetchCalls.length = 0 // 清掉会话自身的 GET/PUT 计数
    queueFetch({ status: 200, body: { revision: 9, updatedAt: 'now' } })
    useSearchStore.getState().addSearchHistoryItem('dirty')
    expect(useSyncStore.getState().pendingCount).toBeGreaterThan(0)

    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(50)

    // 未发生 GET 拉取（队列里的 revision 9 响应没被消费）
    expect(fetchCalls.filter(call => call.includes('GET') && call.includes('/api/sync')).length).toBe(0)
  })

  it('stays silent on pull network failure', async () => {
    fetchQueue.length = 0
    queueFetch({ status: 0, body: null })

    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(50)

    expect(useSyncStore.getState().status).toBe('idle')
    expect(useSyncStore.getState().lastError).toBeNull()
  })

  it('stops pulling after logout detaches the listener', async () => {
    fetchQueue.length = 0
    stopSyncSession()
    fetchCalls.length = 0
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(50)
    expect(fetchCalls.length).toBe(0)
  })
})

describe('local-first upload flow', () => {
  beforeEach(async () => {
    queueFetch({ status: 200, body: emptyServerBody() }, { status: 200, body: { revision: 1, updatedAt: 'now' } })
    await startSyncSession()
  })

  it('debounces store changes into a single upload', async () => {
    fetchQueue.length = 0
    queueFetch({ status: 200, body: { revision: 2, updatedAt: 'now' } })

    useSearchStore.getState().addSearchHistoryItem('query one')
    useSearchStore.getState().addSearchHistoryItem('query two')

    expect(useSyncStore.getState().pendingCount).toBeGreaterThan(0)

    await vi.advanceTimersByTimeAsync(799)
    expect(fetchCalls.filter(call => call.includes('PUT')).length).toBe(1) // 初始上传

    await vi.advanceTimersByTimeAsync(2)
    expect(fetchCalls.filter(call => call.includes('PUT')).length).toBe(2)
    expect(useSyncStore.getState().status).toBe('idle')
    expect(useSyncStore.getState().pendingCount).toBe(0)
  })

  it('marks pending offline and retries with backoff after failure', async () => {
    fetchQueue.length = 0
    queueFetch({ status: 0, body: null })
    queueFetch({ status: 200, body: { revision: 2, updatedAt: 'now' } })

    useViewingHistoryStore.getState().clearViewingHistory()
    await vi.advanceTimersByTimeAsync(810)

    expect(useSyncStore.getState().status).toBe('error')

    await vi.advanceTimersByTimeAsync(1000) // 首次退避 1s
    expect(useSyncStore.getState().status).toBe('idle')
    expect(useSyncStore.getState().serverRevision).toBe(2)
  })

  it('慢上传期间的新修改不会被先到的成功响应清空，也不会并发使用旧版本', async () => {
    let resolveUpload!: (response: Response) => void
    const slow = new Promise<Response>(resolve => { resolveUpload = resolve })
    const fetch = vi.mocked(globalThis.fetch)
    fetch.mockReturnValueOnce(slow)
    const before = fetch.mock.calls.length
    useSearchStore.getState().addSearchHistoryItem('先发')
    await vi.advanceTimersByTimeAsync(801)
    useSearchStore.getState().addSearchHistoryItem('后发')
    await vi.advanceTimersByTimeAsync(801)
    expect(fetch.mock.calls.length).toBe(before + 1)
    resolveUpload(new Response(JSON.stringify({ revision: 2 })))
    await vi.advanceTimersByTimeAsync(0)
    expect(useSyncStore.getState().status).toBe('pending')
    expect(useSyncStore.getState().pendingCount).toBeGreaterThan(0)
    queueFetch({ status: 200, body: { revision: 3 } })
    await vi.advanceTimersByTimeAsync(801)
    expect(lastRequest().headers['If-Match']).toBe('2')
    expect(lastRequest().body).toContain('后发')
    expect(useSyncStore.getState().pendingCount).toBe(0)
  })

  it('退出后到达的旧上传响应不能修改新会话状态', async () => {
    let finish!: (response: Response) => void
    vi.mocked(globalThis.fetch).mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    useSearchStore.getState().addSearchHistoryItem('上一个账号')
    await vi.advanceTimersByTimeAsync(801)
    stopSyncSession()
    queueFetch({ status: 200, body: emptyServerBody() }, { status: 200, body: { revision: 4 } })
    await startSyncSession()
    finish(new Response(JSON.stringify({ revision: 100 })))
    await vi.advanceTimersByTimeAsync(0)
    expect(useSyncStore.getState().serverRevision).toBe(4)
  })

  it('联网时立即重试待传队列，取消原退避计时，认证暂停时不再发请求', async () => {
    queueFetch({ status: 0, body: null }, { status: 200, body: { revision: 2 } })
    useViewingHistoryStore.getState().clearViewingHistory()
    await vi.advanceTimersByTimeAsync(810)
    const before = fetchCalls.length
    resumeSyncOnReconnect()
    await vi.advanceTimersByTimeAsync(0)
    expect(useSyncStore.getState().serverRevision).toBe(2)
    await vi.advanceTimersByTimeAsync(1200)
    useSyncStore.getState().setPaused('登录已过期')
    resumeSyncOnReconnect()
    expect(fetchCalls).toHaveLength(before + 1)
  })

  it('resolves 409 by merging server state and retrying once', async () => {
    fetchQueue.length = 0
    queueFetch(
      { status: 409, body: { code: 'REVISION_CONFLICT', retryable: true, serverRevision: 5 } },
      {
        status: 200,
        body: {
          empty: false,
          schemaVersion: SYNC_SCHEMA_VERSION,
          revision: 5,
          updatedAt: 'now',
          state: {
            schemaVersion: SYNC_SCHEMA_VERSION,
            revision: 5,
            updatedAt: 'now',
            favorites: [],
            viewingHistory: [],
            searchHistory: [],
          },
        },
      },
      { status: 200, body: { revision: 6, updatedAt: 'now' } },
    )

    useSearchStore.getState().addSearchHistoryItem('conflict query')
    await vi.advanceTimersByTimeAsync(810)

    expect(useSyncStore.getState().serverRevision).toBe(6)
    expect(useSyncStore.getState().status).toBe('idle')
    // 本地修改在合并重试后仍然在（local-first 不丢）
    expect(useSearchStore.getState().searchHistory.some(item => item.content === 'conflict query')).toBe(true)
  })

  it('stops at conflict status when retry also conflicts', async () => {
    fetchQueue.length = 0
    queueFetch(
      { status: 409, body: { code: 'REVISION_CONFLICT', serverRevision: 5 } },
      { status: 200, body: { empty: false, schemaVersion: SYNC_SCHEMA_VERSION, revision: 5, updatedAt: 'now', state: { schemaVersion: SYNC_SCHEMA_VERSION, revision: 5, updatedAt: 'now', favorites: [], viewingHistory: [], searchHistory: [] } } },
      { status: 409, body: { code: 'REVISION_CONFLICT', serverRevision: 6 } },
    )
    useSearchStore.getState().addSearchHistoryItem('x')
    await vi.advanceTimersByTimeAsync(810)

    expect(useSyncStore.getState().status).toBe('conflict')
    expect(useSyncStore.getState().lastError).toContain('冲突')
  })

  it('manual retry uploads again', async () => {
    fetchQueue.length = 0
    queueFetch({ status: 200, body: { revision: 3, updatedAt: 'now' } })
    retrySyncNow()
    await vi.advanceTimersByTimeAsync(0)
    expect(useSyncStore.getState().serverRevision).toBe(3)
  })
})
