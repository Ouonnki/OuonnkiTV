import { afterEach, expect, it, vi } from 'vitest'
import { probeMedia, runProbeStep } from './mediaProbe'

const address = 'https://video.example/series/master.m3u8'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('按主清单、相对路径读取子清单和首段，遵循字节范围，不读取其他线路或媒体', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(
        '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=10\nvideo/one.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=20\nvideo/two.m3u8',
      ),
    )
    .mockResolvedValueOnce(
      new Response(
        '#EXTM3U\n#EXTINF:5,\n#EXT-X-BYTERANGE:1024@4096\n../1.ts?sig=abc\n#EXTINF:10,\n2.ts',
      ),
    )
    .mockResolvedValueOnce(new Response('fragment'))
  vi.stubGlobal('fetch', fetch)
  const result = await probeMedia(address, new AbortController().signal)
  expect(result.message).toBe('清单和首段可读取')
  expect(result.elapsedMs).toBeGreaterThanOrEqual(0)
  expect(fetch.mock.calls.map(call => call[0])).toEqual([
    address,
    'https://video.example/series/video/one.m3u8',
    'https://video.example/series/1.ts?sig=abc',
  ])
  expect(fetch.mock.calls[2][1]).toMatchObject({
    cache: 'no-store',
    credentials: 'omit',
    headers: { Range: 'bytes=4096-5119' },
  })
})

it('MP4 服务器忽略 Range 时依然主动停止读取', async () => {
  const cancel = vi.fn()
  const response = new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(32768))
      },
      cancel,
    }),
    { headers: { 'Content-Type': 'video/mp4' } },
  )
  const fetch = vi.fn().mockResolvedValue(response)
  vi.stubGlobal('fetch', fetch)
  const result = await probeMedia(
    'https://video.example/play.mp4?file=1',
    new AbortController().signal,
  )
  expect(result.message).toBe('MP4 文件可读取')
  expect(fetch.mock.calls[0][1].headers.Range).toBe('bytes=0-16383')
  expect(cancel).toHaveBeenCalledTimes(1)
})

it('拒绝无分片的播放清单、错误响应和非媒体页面', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response('#EXTM3U\n#EXT-X-ENDLIST'))
    .mockResolvedValueOnce(new Response('#EXTM3U\n#EXTINF:1,\n1.ts'))
    .mockResolvedValueOnce(new Response('', { status: 404 }))
    .mockResolvedValueOnce(new Response('<html>error</html>'))
  vi.stubGlobal('fetch', fetch)
  const { signal } = new AbortController()
  await expect(probeMedia(address, signal)).rejects.toThrow('缺少可用分片')
  await expect(probeMedia(address, signal)).rejects.toThrow('首段请求失败')
  await expect(probeMedia(address, signal)).rejects.toThrow('非媒体内容')
  await expect(probeMedia('file:///invalid', signal)).rejects.toThrow('不支持的媒体地址')
  expect(fetch).toHaveBeenCalledTimes(4)
})

it('用户取消或请求停滞会主动终止，正常返回后释放监听和计时器', async () => {
  vi.useFakeTimers()
  const controller = new AbortController()
  let request!: AbortSignal
  const wait = (signal: AbortSignal) => {
    request = signal
    return new Promise<void>(() => {})
  }
  const slow = runProbeStep(controller.signal, wait)
  const timed = expect(slow).rejects.toThrow('超时')
  await vi.advanceTimersByTimeAsync(8000)
  await timed
  expect(request.aborted).toBe(true)
  const pending = runProbeStep(controller.signal, wait)
  await vi.advanceTimersByTimeAsync(0)
  controller.abort()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  expect(request.aborted).toBe(true)
  const next = new AbortController()
  const remove = vi.spyOn(next.signal, 'removeEventListener')
  expect(await runProbeStep(next.signal, async () => 'ok')).toBe('ok')
  expect(remove).toHaveBeenCalledTimes(1)
})
