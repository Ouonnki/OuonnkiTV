import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSettingStore } from '@/shared/store/settingStore'
import { fetchRemoteJson } from './fetchSources'

function createResponse(body: unknown, status = 200, statusText = 'OK'): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText,
    json: vi.fn().mockResolvedValue(body),
  } as unknown as Response
}

describe('fetchRemoteJson', () => {
  beforeEach(() => {
    useSettingStore.getState().setNetworkSettings({
      isProxyEnabled: false,
      proxyUrl: '/proxy?url=',
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    useSettingStore.getState().resetSettings()
  })

  it('关闭代理时直接请求目标地址', async () => {
    const payload = [{ name: '直连源' }]
    const fetchMock = vi.fn().mockResolvedValue(createResponse(payload))
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchRemoteJson('https://example.com/sources.json')).resolves.toEqual(payload)
    expect(fetchMock).toHaveBeenCalledWith('https://example.com/sources.json')
  })

  it('开启代理时使用代理地址请求', async () => {
    const targetUrl = 'https://example.com/sources.json'
    const fetchMock = vi.fn().mockResolvedValue(createResponse([]))
    vi.stubGlobal('fetch', fetchMock)
    useSettingStore.getState().setNetworkSettings({
      isProxyEnabled: true,
      proxyUrl: '/proxy?url=',
    })

    await fetchRemoteJson(targetUrl)

    expect(fetchMock).toHaveBeenCalledWith(`/proxy?url=${encodeURIComponent(targetUrl)}`)
  })

  it('HTTP 非 2xx 响应抛出带状态码的错误', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(createResponse(null, 502, 'Bad Gateway')))

    await expect(fetchRemoteJson('https://example.com/sources.json')).rejects.toThrow(
      'HTTP 502: Bad Gateway',
    )
  })
})
