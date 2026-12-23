import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { batchCheckSubscriptions } from './health-check'
import { useHealthStore } from '@/shared/store/healthStore'
import { useSettingStore } from '@/shared/store/settingStore'
import type { VideoSourceSubscription } from '@/shared/types/subscription'

const subscription: VideoSourceSubscription = {
  id: 'sub-1',
  name: '测试订阅',
  url: 'https://slow.example/subscription.json',
  sourceCount: 0,
  lastRefreshedAt: null,
  lastRefreshSuccess: false,
  lastRefreshError: null,
  refreshInterval: 0,
  createdAt: new Date(0),
}

const getResult = () => useHealthStore.getState().results['subscription:sub-1']

beforeEach(() => {
  useHealthStore.setState({ results: {} })
  useSettingStore.setState(state => ({
    ...state,
    network: { ...state.network, defaultTimeout: 500, isProxyEnabled: false, proxyUrl: '', concurrencyLimit: 1 },
  }))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('batchCheckSubscriptions 超时判定', () => {
  it("HEAD 请求 rejected value 为字符串 'timeout' 时判超时（Chromium abort reason）", async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject('timeout')),
    )
    await batchCheckSubscriptions([subscription])
    expect(getResult()?.status).toBe('timeout')
  })

  it('HEAD 返回 405 后回退 GET，GET 超时同样判超时', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(new Response(null, { status: 405 })).mockRejectedValueOnce('timeout'),
    )
    await batchCheckSubscriptions([subscription])
    expect(getResult()?.status).toBe('timeout')
  })

  it('AbortError 仍判超时', async () => {
    const abortError = new Error('The operation was aborted')
    abortError.name = 'AbortError'
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(abortError)),
    )
    await batchCheckSubscriptions([subscription])
    expect(getResult()?.status).toBe('timeout')
  })

  it('普通网络错误不误判超时', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('boom'))),
    )
    await batchCheckSubscriptions([subscription])
    expect(getResult()?.status).toBe('error')
  })
})
