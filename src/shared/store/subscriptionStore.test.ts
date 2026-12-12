import { afterEach, describe, expect, it, vi } from 'vitest'
import { useApiStore } from './apiStore'
import { useSubscriptionStore } from './subscriptionStore'
import { useSettingStore } from './settingStore'

describe('subscriptionStore replaceSubscriptions', () => {
  afterEach(() => {
    useSubscriptionStore.getState().clearSubscriptions()
    useApiStore.setState({ videoAPIs: [] })
    useSettingStore.getState().resetSettings()
    vi.unstubAllGlobals()
  })

  it('恢复订阅并立即拉取对应视频源', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        {
          name: '订阅源',
          url: 'https://video.example.com/api',
          apiConfig: {
            search: { path: '/custom/search?wd=' },
          },
        },
      ],
    })
    vi.stubGlobal('fetch', fetchMock)

    await useSubscriptionStore.getState().replaceSubscriptions([
      {
        id: 'subscription-1',
        name: '测试订阅',
        url: 'https://example.com/subscription.json',
        refreshInterval: 30,
      },
    ])

    expect(useSubscriptionStore.getState().subscriptions[0]).toMatchObject({
      id: 'subscription-1',
      name: '测试订阅',
      sourceCount: 1,
      lastRefreshSuccess: true,
      refreshInterval: 30,
    })
    expect(useApiStore.getState().videoAPIs[0]).toMatchObject({
      id: expect.stringMatching(/^sub:subscription-1:v2-/),
      name: '订阅源',
      apiConfig: {
        search: { path: '/custom/search?wd=' },
      },
    })
    expect(fetchMock).toHaveBeenCalledWith(
      `/proxy?url=${encodeURIComponent('https://example.com/subscription.json')}`,
    )
  })

  it('关闭代理时订阅列表直接请求远程地址', async () => {
    useSettingStore.getState().setNetworkSettings({ isProxyEnabled: false })
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [{ name: '直连源', url: 'https://video.example.com/api' }],
    })
    vi.stubGlobal('fetch', fetchMock)

    await useSubscriptionStore.getState().replaceSubscriptions([
      {
        id: 'subscription-direct',
        url: 'https://example.com/direct.json',
      },
    ])

    expect(fetchMock).toHaveBeenCalledWith('https://example.com/direct.json')
    expect(useSubscriptionStore.getState().subscriptions[0]).toMatchObject({
      lastRefreshSuccess: true,
      sourceCount: 1,
    })
  })
})
