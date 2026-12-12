export type PlaybackFailure = 'browser' | 'format' | 'network' | 'unknown'

export const failureHelp: Record<PlaybackFailure, string> = {
  browser: '浏览器缺少播放能力。请更新浏览器或 Android System WebView，再重新加载。',
  format: '媒体格式或编码无法播放。请切换视频源，或尝试支持该编码的设备。',
  network: '无法读取视频数据。请检查网络连接，或检测本集线路后重试。',
  unknown: '请重试当前线路，或检测本集线路后换源。',
}

export function classifyPlaybackError(
  code?: number,
  type?: string,
  details?: string,
): PlaybackFailure {
  if (type === 'unsupported') return 'browser'
  if (code === 3 || code === 4 || /codec|parsing/i.test(details ?? '') ||
      type === 'mediaError' || type === 'muxError' || type === 'keySystemError') return 'format'
  if (type === 'networkError' || code === 2) return 'network'
  return 'unknown'
}
