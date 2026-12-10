import { describe, expect, it } from 'vitest'

import { useApiStore } from './apiStore'
import { useSettingStore } from './settingStore'
import { useSubscriptionStore } from './subscriptionStore'

/** 服务端同步的版本计数（设置/视频源/订阅）：用户变更递增，同步回写（直接 setState）不递增 */
describe('sync version counters', () => {
  it('settingStore：设置变更递增 settingsVersion', () => {
    const before = useSettingStore.getState().settingsVersion
    useSettingStore.getState().setPlaybackSettings({ defaultVolume: 0.3 })
    expect(useSettingStore.getState().settingsVersion).toBe(before + 1)
  })

  it('apiStore：源变更递增 sourcesVersion，直接 setState（同步回写路径）不递增', () => {
    const before = useApiStore.getState().sourcesVersion
    useApiStore.getState().addAndUpdateVideoAPI({ id: 'src-counter-test', name: 't', url: 'https://t', isEnabled: true })
    expect(useApiStore.getState().sourcesVersion).toBe(before + 1)

    useApiStore.setState({ sourcesVersion: 99, videoAPIs: [] }) // 模拟 applyRemoteState 回写
    expect(useApiStore.getState().sourcesVersion).toBe(99)
  })

  it('subscriptionStore：条目变更递增 subscriptionsVersion，直接 setState 不递增', () => {
    useSubscriptionStore.setState({
      subscriptions: [
        {
          id: 'sub-counter-test',
          name: 't',
          url: 'https://t',
          sourceCount: 0,
          lastRefreshedAt: null,
          lastRefreshSuccess: false,
          lastRefreshError: null,
          refreshInterval: 60,
          createdAt: new Date(0),
        },
      ],
      subscriptionsVersion: 0,
    })
    useSubscriptionStore.getState().setRefreshInterval('sub-counter-test', 30)
    expect(useSubscriptionStore.getState().subscriptionsVersion).toBe(1)
  })
})
