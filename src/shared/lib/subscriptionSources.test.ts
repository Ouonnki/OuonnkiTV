import { afterEach, describe, expect, it, vi } from 'vitest'
import { useSubscriptionStore } from '@/shared/store/subscriptionStore'
import { useApiStore } from '@/shared/store/apiStore'
import { useTombstoneStore } from '@/shared/sync/tombstoneStore'
import { mergeUserState, type CoreUserState } from '@/shared/sync/merge'
import { buildSubscriptionSources, resolvePlaybackSource } from './subscriptionSources'

const defaults = { defaultTimeout: 5000, defaultRetry: 1 }
const a = { name: '甲', id: 'abc', url: 'https://a.example/api?token=secret' }
const b = { name: '乙', url: 'https://b.example/api' }
const c = { name: '丙', url: 'https://c.example/api' }
const legacy = { ...a, id: 'sub:sub1:0', isEnabled: false }
const subscription = { id: 'sub1', url: 'https://example.test/sub.json' }
const api = useApiStore.getState()
const store = useSubscriptionStore.getState()
const response = (list: unknown) => ({ ok: true, json: async () => list })

function snapshot(): CoreUserState {
  return {
    schemaVersion: 1,
    revision: 1,
    updatedAt: new Date().toISOString(),
    favorites: [],
    viewingHistory: [],
    searchHistory: [],
    subscriptions: useSubscriptionStore.getState().subscriptions,
    videoSources: useApiStore.getState().videoAPIs,
    tombstones: useTombstoneStore.getState().tombstones,
  }
}

afterEach(() => {
  store.clearSubscriptions()
  useTombstoneStore.getState().clearTombstones()
  useApiStore.setState({ videoAPIs: [] })
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('订阅源标识和兼容链接', () => {
  it('稳定 ID 不依赖顺序或位置，链接不暴露密钥，保留用户的启停选择', () => {
    const first = buildSubscriptionSources('sub1', [a, b], [], defaults)
    first[0].isEnabled = false
    const next = buildSubscriptionSources('sub1', [b, c, { ...a, name: '新甲' }], first, defaults)
    expect(next[2]).toMatchObject({ id: first[0].id, isEnabled: false })
    expect(next[0].id).toBe(first[1].id)
    expect(next[2].id).not.toContain('secret')
    expect(buildSubscriptionSources('sub1', [a, b], [], defaults).map(s => s.id)).toEqual(
      first.map(s => s.id),
    )
  })

  it('旧源未刷新时照常播放；刷新重排仅允许来源名称与快照均对应的唯一别名', () => {
    expect(resolvePlaybackSource([legacy], legacy.id, a.name)).toBe(legacy)
    expect(resolvePlaybackSource([legacy], legacy.id, b.name)).toBeUndefined()
    const next = buildSubscriptionSources('sub1', [b, a], [legacy], defaults)
    expect(resolvePlaybackSource(next, legacy.id, a.name)).toMatchObject({
      url: a.url,
      isEnabled: false,
    })
    const again = buildSubscriptionSources('sub1', [a], next, defaults)
    expect(resolvePlaybackSource(again, legacy.id, a.name)?.url).toBe(a.url)
    const removed = buildSubscriptionSources('sub1', [b], again, defaults)
    expect(resolvePlaybackSource(removed, legacy.id)).toBeUndefined()
    const ambiguous = buildSubscriptionSources(
      'sub1',
      [a, { ...a, id: 'duplicate' }],
      [legacy],
      defaults,
    )
    expect(resolvePlaybackSource(ambiguous, legacy.id)).toBeUndefined()
  })

  it('坏响应或重复 ID 不覆盖上次成功的列表，正常空列表表示下架', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(response([a, b]))
    vi.stubGlobal('fetch', fetch)
    await store.replaceSubscriptions([subscription])
    const original = snapshot().videoSources!
    for (const bad of [{}, [a, null], [a, { ...b, id: 'abc' }], [{ ...a, url: 'invalid' }]]) {
      fetch.mockResolvedValueOnce(response(bad))
      await store.refreshSubscription('sub1')
      expect(snapshot().videoSources).toEqual(original)
      expect(snapshot().subscriptions?.[0].lastRefreshSuccess).toBe(false)
      expect(snapshot().tombstones).toEqual([])
    }
    fetch.mockResolvedValueOnce(response([]))
    await store.refreshSubscription('sub1')
    expect(snapshot().videoSources).toEqual([])
    expect(snapshot().tombstones?.map(t => t.id)).toEqual(original.map(item => `src:${item.id}`))
  })

  it('并发刷新只采用最新请求，取消订阅后忽略晚到的结果', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(response([a]))
    vi.stubGlobal('fetch', fetch)
    await store.replaceSubscriptions([subscription])
    let finish!: (value: ReturnType<typeof response>) => void
    fetch.mockImplementation(
      () =>
        new Promise(resolve => {
          finish = resolve
        }),
    )
    const old = store.refreshSubscription('sub1')
    fetch.mockResolvedValueOnce(response([b]))
    await store.refreshSubscription('sub1')
    finish(response([a]))
    await old
    expect(snapshot().videoSources?.map(s => s.name)).toEqual(['乙'])
    const late = store.refreshSubscription('sub1')
    store.removeSubscription('sub1')
    finish(response([b]))
    await late
    expect(snapshot().videoSources).toEqual([])
  })
})

describe('跨设备同步订阅删除', () => {
  it('清单下架后忽略高版本的旧设备数据，保留无关手动源；取消订阅同时去除孤立子源', async () => {
    vi.useFakeTimers()
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(response([a, b]))
      .mockResolvedValueOnce(response([b]))
    vi.stubGlobal('fetch', fetch)
    await store.replaceSubscriptions([subscription])
    const old = { ...snapshot(), sourcesVersion: 100, subscriptionsVersion: 100 }
    old.videoSources = [...old.videoSources!, legacy, { ...c, id: 'manual', isEnabled: true }]
    vi.advanceTimersByTime(100)
    await store.refreshSubscription('sub1')
    const current = snapshot()
    for (const merged of [mergeUserState(old, current), mergeUserState(current, old)]) {
      expect(merged.videoSources?.map(s => s.name).sort()).toEqual(['乙', '丙'].sort())
      expect(merged.subscriptions?.[0].sourceCount).toBe(1)
    }
    store.removeSubscription('sub1')
    const removed = snapshot()
    expect(mergeUserState(removed, old).videoSources?.map(s => s.id)).toEqual(['manual'])
    expect(mergeUserState(old, removed).videoSources?.map(s => s.id)).toEqual(['manual'])
  })

  it('重复导入相同订阅时保留原关联，未产生订阅删除墓碑', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response([a])))
    await store.replaceSubscriptions([subscription])
    const id = snapshot().videoSources![0].id
    api.setApiEnabled(id, false)
    await store.replaceSubscriptions([subscription])
    expect(snapshot().videoSources![0]).toMatchObject({ id, isEnabled: false })
    expect(snapshot().tombstones).toEqual([])
  })
})
