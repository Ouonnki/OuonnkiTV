import { afterEach, describe, expect, it, vi } from 'vitest'
import { useApiStore } from '@/shared/store/apiStore'
import { useSettingStore } from '@/shared/store/settingStore'
import { checkSeries, useSeriesUpdates } from './useSeriesUpdates'

const source = { id: 'a', name: '甲', url: 'https://example.com', isEnabled: true }
const target = { key: 'test', source, vodId: '11' }

afterEach(() => {
  vi.useRealTimers()
  useApiStore.setState({ videoAPIs: [] })
  useSettingStore.getState().resetSettings()
  useSeriesUpdates.setState({ updates: {} })
})

describe('剧集检查限频', () => {
  it('并发请求合并，15 分钟后可再次检查，失败时保留上次成功结果', async () => {
    vi.useFakeTimers()
    useApiStore.setState({ videoAPIs: [source] })
    const getDetail = vi
      .fn()
      .mockResolvedValueOnce({
        success: true,
        episodes: ['https://example.com/1.m3u8'],
        videoInfo: { episodes_names: ['第9集'] },
      })
      .mockRejectedValue(new Error('临时网络异常'))
    await Promise.all([checkSeries({ getDetail }, target), checkSeries({ getDetail }, target)])
    vi.advanceTimersByTime(15 * 60 * 1000 - 1)
    await checkSeries({ getDetail }, target)
    expect(getDetail).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1)
    await checkSeries({ getDetail }, target)
    expect(getDetail).toHaveBeenCalledTimes(2)
    expect(useSeriesUpdates.getState().updates.test).toMatchObject({
      failed: true,
      episodes: [{ name: '第9集' }],
    })
    await checkSeries({ getDetail }, target, undefined, true)
    expect(getDetail).toHaveBeenCalledTimes(3)
  })

  it('不请求已隐藏的历史、已取消的追更或禁用的来源', async () => {
    const getDetail = vi.fn()
    useApiStore.setState({ videoAPIs: [source] })
    useSettingStore.getState().setPlaybackSettings({ isViewingHistoryVisible: false })
    await checkSeries({ getDetail }, target)
    await checkSeries({ getDetail }, target, 'deleted', true)
    useSettingStore.getState().setPlaybackSettings({ isViewingHistoryVisible: true })
    useApiStore.setState({ videoAPIs: [{ ...source, isEnabled: false }] })
    await checkSeries({ getDetail }, target, undefined, true)
    expect(getDetail).not.toHaveBeenCalled()
  })
})
