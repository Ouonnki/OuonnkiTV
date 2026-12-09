import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchUpstreamUpdate } from './useUpdateCheck'
import { useSettingStore } from '@/shared/store/settingStore'

const MANIFEST_URL = 'https://update.example/manifest.json'

const higherManifest = {
  schema: 1,
  releases: [
    { version: '99.0.0', date: '2026-12-10', title: '上游测试版', highlights: ['上游新能力'] },
  ],
}

const okResponse = () =>
  ({ ok: true, status: 200, json: async () => higherManifest }) as unknown as Response

const failResponse = () => ({ ok: false, status: 500 }) as unknown as Response

function setProxy(enabled: boolean) {
  useSettingStore.setState(state => ({
    network: { ...state.network, isProxyEnabled: enabled },
  }))
}

describe('fetchUpstreamUpdate', () => {
  beforeEach(() => {
    setProxy(false)
  })

  it('直连成功时直接使用直连结果', async () => {
    const fetchLike = vi.fn().mockResolvedValue(okResponse())
    const result = await fetchUpstreamUpdate(MANIFEST_URL, fetchLike as unknown as typeof fetch)

    expect(fetchLike).toHaveBeenCalledTimes(1)
    expect(fetchLike).toHaveBeenCalledWith(MANIFEST_URL, expect.anything())
    expect(result?.version).toBe('99.0.0')
  })

  it('直连失败且启用代理时经代理回退成功', async () => {
    setProxy(true)
    const fetchLike = vi
      .fn()
      .mockResolvedValueOnce(failResponse())
      .mockResolvedValueOnce(okResponse())
    const result = await fetchUpstreamUpdate(MANIFEST_URL, fetchLike as unknown as typeof fetch)

    expect(fetchLike).toHaveBeenCalledTimes(2)
    const [secondUrl] = fetchLike.mock.calls[1] as [string]
    expect(secondUrl).toContain(encodeURIComponent(MANIFEST_URL))
    expect(result?.version).toBe('99.0.0')
  })

  it('直连失败且未启用代理时返回 null', async () => {
    const fetchLike = vi.fn().mockResolvedValue(failResponse())
    const result = await fetchUpstreamUpdate(MANIFEST_URL, fetchLike as unknown as typeof fetch)

    expect(fetchLike).toHaveBeenCalledTimes(1)
    expect(result).toBeNull()
  })

  it('直连与代理都失败时返回 null', async () => {
    setProxy(true)
    const fetchLike = vi.fn().mockRejectedValue(new Error('network error'))
    const result = await fetchUpstreamUpdate(MANIFEST_URL, fetchLike as unknown as typeof fetch)

    expect(fetchLike).toHaveBeenCalledTimes(2)
    expect(result).toBeNull()
  })

  it('远端版本不高于本地时返回 null', async () => {
    const lowManifest = {
      schema: 1,
      releases: [
        { version: '0.0.1', date: '2026-12-10', title: '旧版本', highlights: ['x'] },
      ],
    }
    const fetchLike = vi
      .fn()
      .mockResolvedValue({ ok: true, status: 200, json: async () => lowManifest } as unknown as Response)
    const result = await fetchUpstreamUpdate(MANIFEST_URL, fetchLike as unknown as typeof fetch)

    expect(result).toBeNull()
  })

  it('manifest 缺少 releases 字段时返回 null', async () => {
    const fetchLike = vi
      .fn()
      .mockResolvedValue({ ok: true, status: 200, json: async () => ({ schema: 1 }) } as unknown as Response)
    const result = await fetchUpstreamUpdate(MANIFEST_URL, fetchLike as unknown as typeof fetch)

    expect(result).toBeNull()
  })
})
