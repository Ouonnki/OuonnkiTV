import { afterEach, expect, it, vi } from 'vitest'
import { createCmsClient, type VideoSource } from '../index'

const source: VideoSource = { id: 'a', name: '甲', url: 'https://a.example', isEnabled: true }

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('单源请求兼容原调用，可指定页码、取消信号，区分无匹配、失败与超时', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response('{"list":[]}'))
    .mockResolvedValueOnce(new Response('{"list":[{"vod_id":1,"vod_name":"片名"}]}'))
    .mockResolvedValueOnce(new Response('', { status: 503 }))
    .mockResolvedValueOnce(new Response('', { status: 504 }))
    .mockResolvedValueOnce(new Response('{"status":"invalid"}'))
  const client = createCmsClient({ requestAdapter: { fetch } })
  expect(await client.search('a', source)).toMatchObject({ success: true, items: [] })
  const { signal } = new AbortController()
  expect(await client.search('a', source, 2, signal)).toMatchObject({
    success: true,
    items: [{ source_code: 'a' }],
    pagination: { page: 2 },
  })
  expect(fetch.mock.calls[1][0]).toContain('wd=a&pg=2')
  expect(fetch.mock.calls[1][1].signal.aborted).toBe(true)
  expect(signal.aborted).toBe(false)
  expect(await client.search('a', source)).toMatchObject({ success: false, timedOut: false })
  expect(await client.search('a', source)).toMatchObject({ success: false, timedOut: true })
  expect(await client.search('a', source)).toMatchObject({ success: false, items: [] })
})

it('收到响应头后正文持续挂起，按源超时并释放本次请求', async () => {
  vi.useFakeTimers()
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: () => new Promise(() => {}) })
  const client = createCmsClient({ requestAdapter: { fetch } })
  const { signal } = new AbortController()
  const removeListener = vi.spyOn(signal, 'removeEventListener')
  const request = client.search('慢源', { ...source, timeout: 100 }, 1, signal)
  await vi.advanceTimersByTimeAsync(101)
  expect(await request).toMatchObject({ success: false, timedOut: true })
  expect(fetch.mock.calls[0][1].signal.aborted).toBe(true)
  expect(removeListener).toHaveBeenCalledTimes(1)
  expect(signal.aborted).toBe(false)
})

it('浏览器超时重试耗尽时返回超时，用户取消不重试', async () => {
  vi.useFakeTimers()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const fetch = vi.fn(
    (_url: string, { signal }: RequestInit) =>
      new Promise<Response>((_, reject) => {
        signal?.addEventListener('abort', () => reject(new TypeError('failed')))
      }),
  )
  vi.stubGlobal('fetch', fetch)
  const client = createCmsClient({ defaultTimeout: 100, defaultRetry: 1 })
  const pending = client.search('超时', source)
  await vi.advanceTimersByTimeAsync(201)
  expect(await pending).toMatchObject({ success: false, timedOut: true })
  expect(fetch).toHaveBeenCalledTimes(2)
  const controller = new AbortController()
  const cancelled = client.search('取消', source, 1, controller.signal)
  controller.abort()
  expect(await cancelled).toMatchObject({ success: false, timedOut: false })
  expect(fetch).toHaveBeenCalledTimes(3)
})

it('保留聚合搜索的增量结果与进度事件', async () => {
  const fetch = vi.fn().mockResolvedValue(new Response('{"list":[]}'))
  const client = createCmsClient({ requestAdapter: { fetch } })
  const onProgress = vi.fn()
  const onResult = vi.fn()
  client.on('search:progress', onProgress)
  client.on('search:result', onResult)
  expect(await client.aggregatedSearch('a', [source], 1)).toEqual([])
  expect(onProgress).toHaveBeenCalledWith(expect.objectContaining({ completed: 1, total: 1 }))
  expect(onResult).toHaveBeenCalledWith(expect.objectContaining({ source, items: [] }))
})
