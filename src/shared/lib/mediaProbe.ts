/** 仅测试清单和第一段的可达性，既不缓存媒体，也不启动播放器。 */
const PLAYLIST_LIMIT = 128 * 1024
const SAMPLE_LIMIT = 16 * 1024
const STEP_TIMEOUT_MS = 8000

export class ProbeError extends Error {}

export function probeFailure(error: unknown) {
  return error instanceof ProbeError ? error.message : '请求失败，请检查网络或跨域设置'
}

/** 包含响应体读取时间。适配器若不能主动取消，超时后也能释放探测队列。 */
export async function runProbeStep<T>(
  signal: AbortSignal,
  check: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  if (signal.aborted) throw signal.reason
  const controller = new AbortController()
  const cancel = () => controller.abort()
  signal.addEventListener('abort', cancel, { once: true })
  const timer = setTimeout(cancel, STEP_TIMEOUT_MS)
  try {
    const stopped = new Promise<never>((_, reject) => {
      controller.signal.addEventListener(
        'abort',
        () => {
          reject(signal.aborted ? signal.reason : new ProbeError('检测超时'))
        },
        { once: true },
      )
    })
    return await Promise.race([Promise.resolve().then(() => check(controller.signal)), stopped])
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', cancel)
    controller.abort()
  }
}

function mediaUrl(value: string, base?: string) {
  const url = new URL(value, base)
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    throw new ProbeError('不支持的媒体地址')
  }
  return url
}

type SampleKind = '播放清单' | '首段' | '视频文件'

async function sample(
  url: URL,
  kind: SampleKind,
  signal: AbortSignal,
  offset = 0,
  length = SAMPLE_LIMIT,
) {
  if (signal.aborted) throw signal.reason
  const playlist = kind === '播放清单'
  const limit = playlist ? PLAYLIST_LIMIT : Math.min(SAMPLE_LIMIT, length)
  const response = await fetch(url.href, {
    signal,
    cache: 'no-store',
    credentials: url.href.startsWith(location.origin + '/try/') ? 'same-origin' : 'omit',
    referrerPolicy: 'no-referrer',
    headers: playlist ? undefined : { Range: `bytes=${offset}-${offset + limit - 1}` },
  })
  if (!response.ok) throw new ProbeError(`${kind}请求失败（HTTP ${response.status}）`)
  const mime = response.headers.get('Content-Type') || ''
  if (/text\/html|application\/json/i.test(mime)) throw new ProbeError(`${kind}返回了非媒体内容`)
  const reader = response.body?.getReader()
  if (!reader) throw new ProbeError(`${kind}无响应内容`)
  // 即使上游忽略 Range 直接返回整个视频，也只保留限制内的样本。
  const sample = new Uint8Array(limit)
  let size = 0
  try {
    while (size < limit) {
      const { value, done } = await reader.read()
      if (done) break
      const bytes = value.subarray(0, limit - size)
      sample.set(bytes, size)
      size += bytes.byteLength
    }
  } finally {
    void reader.cancel().catch(() => {})
  }
  if (!size) throw new ProbeError(`${kind}为空`)
  const bytes = sample.subarray(0, size)
  const start = new TextDecoder().decode(bytes.subarray(0, 64))
  if (/^\s*(?:<!doctype|<html|\{\s*")/i.test(start)) throw new ProbeError(`${kind}返回了非媒体内容`)
  return {
    bytes,
    url: response.url || url.href,
    mp4: start.slice(4, 8) === 'ftyp' || /video\/mp4/i.test(mime),
  }
}

async function probePlaylist(url: URL, signal: AbortSignal, depth = 0): Promise<string> {
  const { bytes, url: base, mp4 } = await sample(url, '播放清单', signal)
  if (mp4) return 'MP4 文件可读取'
  const lines = new TextDecoder()
    .decode(bytes)
    .split(/\r?\n/)
    .map(line => line.trim())
  if (bytes.length === PLAYLIST_LIMIT) lines.pop() // 可能截在地址中间
  if (lines[0] !== '#EXTM3U') throw new ProbeError('播放清单格式无效')
  let variant = false
  let segment = false
  let offset = 0
  let length = SAMPLE_LIMIT
  for (const line of lines) {
    if (line.startsWith('#EXT-X-STREAM-INF:')) variant = true
    if (line.startsWith('#EXTINF:')) segment = true
    if (line.startsWith('#EXT-X-BYTERANGE:')) {
      const [size, start] = line.slice('#EXT-X-BYTERANGE:'.length).split('@')
      offset = Number(start || 0)
      length = Number(size)
    }
    if (!line || line.startsWith('#')) continue
    const next = mediaUrl(line, base)
    if (variant) {
      if (depth >= 2) throw new ProbeError('播放清单嵌套过深')
      return probePlaylist(next, signal, depth + 1)
    }
    if (
      !segment ||
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      !Number.isSafeInteger(length) ||
      length <= 0
    )
      break
    await sample(next, '首段', signal, offset, length)
    return '清单和首段可读取'
  }
  throw new ProbeError('播放清单缺少可用分片')
}

export async function probeMedia(address: string, signal: AbortSignal) {
  const start = performance.now()
  const url = mediaUrl(address)
  const message = await runProbeStep(signal, async active => {
    if (!/\.mp4$/i.test(url.pathname)) return probePlaylist(url, active)
    const file = await sample(url, '视频文件', active)
    if (!file.mp4) throw new ProbeError('视频文件格式无效')
    return 'MP4 文件可读取'
  })
  return { message, elapsedMs: Math.round(performance.now() - start) }
}
