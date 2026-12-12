import { expect, it } from 'vitest'
import { classifyPlaybackError, failureHelp } from './playbackError'

it('区分网络、媒体格式和浏览器播放能力，并提供相应处理建议', () => {
  expect(classifyPlaybackError(2)).toBe('network')
  expect(classifyPlaybackError(3)).toBe('format')
  expect(classifyPlaybackError(4)).toBe('format')
  expect(classifyPlaybackError(undefined, 'networkError', 'manifestParsingError')).toBe('format')
  expect(classifyPlaybackError(undefined, 'networkError', 'fragLoadTimeout')).toBe('network')
  expect(classifyPlaybackError(undefined, 'unsupported')).toBe('browser')
  expect(failureHelp.browser).toContain('更新浏览器')
  expect(failureHelp.network).toContain('检查网络')
  expect(failureHelp.format).toContain('切换视频源')
})
