import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type Artplayer from 'artplayer'
import type { CmsClient } from '@ouonnki/cms-core'
import { usePlaybackRecovery, type PlaybackTarget } from './usePlaybackRecovery'

const detail = {
  success: true,
  episodes: ['https://media.example/1', 'https://media.example/2'],
  videoInfo: { title: '剧集 第一季', episodes_names: ['01', '02'] },
}
const original = { sourceCode: 'a', vodId: '10', index: 1, detail }
const sources = ['a', 'b', 'c'].map(id => ({ id, name: id, url: 'https://test.example', isEnabled: true }))
const options = sources.map(({ id }) => ({
  sourceCode: id, sourceName: id, bestVodId: id + '1', seasonHints: [1], bestScore: 0,
}))
const getDetail = vi.fn<CmsClient['getDetail']>()
const client = { getDetail }
const retry = vi.fn()
const switchTo = vi.fn()
let controls: ReturnType<typeof usePlaybackRecovery>
let root: Root
let video: HTMLVideoElement

function Harness({ art, current }: { art: Artplayer; current: PlaybackTarget }) {
  controls = usePlaybackRecovery({
    art, current, sources, options, season: 1, movie: false, automatic: true,
    client, retry, switchTo,
  })
  return null
}

function load(position: number, current: PlaybackTarget = original) {
  video = document.createElement('video')
  const art = { video, currentTime: position } as Artplayer
  act(() => root.render(createElement(Harness, { art, current })))
}

async function fail() {
  await act(async () => {
    video.dispatchEvent(new Event('error'))
    video.dispatchEvent(new Event('hls-fatal-error'))
  })
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  root = createRoot(document.createElement('div'))
  getDetail.mockResolvedValue(detail)
  load(42)
})

afterEach(() => {
  act(() => root.unmount())
  vi.unstubAllGlobals()
})

it('一次中断只重试一次且保留进度，备用源失败后允许撤回', async () => {
  await fail()
  expect(retry).toHaveBeenCalledExactlyOnceWith(42)
  expect(getDetail).not.toHaveBeenCalled()
  load(0)
  await fail()
  const target = { sourceCode: 'b', vodId: 'b1', index: 1, detail }
  expect(switchTo).toHaveBeenCalledExactlyOnceWith(target, 42)
  load(0, target)
  await fail()
  expect(controls.phase).toBe('failed')
  expect(getDetail).toHaveBeenCalledTimes(1)
  act(() => controls.undo?.())
  expect(switchTo).toHaveBeenLastCalledWith(original, 42)
})

it('备用源缺少当前集时保留原线路，不继续尝试第三个源', async () => {
  getDetail.mockResolvedValueOnce({
    success: true, episodes: ['one'], videoInfo: { title: '剧集 第一季', episodes_names: ['01'] },
  })
  await fail()
  load(0)
  await fail()
  expect(controls.phase).toBe('unavailable')
  expect(getDetail).toHaveBeenCalledTimes(1)
  expect(switchTo).not.toHaveBeenCalled()
})

it('失败后手动切集或恢复播放会移除旧错误', async () => {
  load(0)
  await fail()
  expect(controls.phase).toBe('failed')
  load(0, { ...original, index: 0 })
  expect(controls.phase).toBeUndefined()
  await fail()
  expect(controls.phase).toBe('failed')
  act(() => { video.dispatchEvent(new Event('playing')) })
  expect(controls.phase).toBeUndefined()
})

it('用户切集时取消迟到的同集探测', async () => {
  let deliver!: (response: typeof detail) => void
  getDetail.mockImplementationOnce(() => new Promise(resolve => { deliver = resolve }))
  await fail()
  load(0)
  await fail()
  expect(controls.phase).toBe('checking')
  load(0, { ...original, index: 0 })
  await act(async () => deliver(detail))
  expect(controls.phase).toBeUndefined()
  expect(switchTo).not.toHaveBeenCalled()
})
