import { afterEach, expect, it, vi } from 'vitest'
import {
  fitsDuration,
  listenForSkips,
  loadSkipRule,
  markSkipPoint,
  saveSkipRule,
} from './episodeSkip'

const rule = { duration: 120, intro: 12, outro: 10 }

afterEach(() => {
  localStorage.clear()
})

it('按当前时间标记片头结束、片尾剩余，拒绝越界和重叠的区间', () => {
  const intro = markSkipPoint(null, 'intro', 12, 120)
  expect(intro).toEqual({ duration: 120, intro: 12, outro: 0 })
  expect(markSkipPoint(intro, 'outro', 110, 120)).toEqual(rule)
  expect(markSkipPoint(intro, 'outro', 8, 120)).toBeNull()
  expect(markSkipPoint(rule, 'intro', 110, 120)).toBeNull()
  expect(markSkipPoint(null, 'intro', 0, 120)).toBeNull()
  expect(markSkipPoint(null, 'outro', 120, 120)).toBeNull()
  expect(markSkipPoint(rule, 'intro', 10, 180)).toBeNull()
  expect(markSkipPoint(null, 'intro', 30, Infinity)).toBeNull()
})

it('保存只影响所选剧季，清除和损坏的记录不影响其他规则', () => {
  expect(saveSkipRule('season1', rule)).toBe(true)
  expect(loadSkipRule('season1')).toEqual(rule)
  expect(loadSkipRule('season2')).toBeNull()
  expect(saveSkipRule('season2', { ...rule, outro: 0 })).toBe(true)
  expect(saveSkipRule('season1', null)).toBe(true)
  expect(loadSkipRule('season1')).toBeNull()
  expect(loadSkipRule('season2')?.intro).toBe(12)
  expect(saveSkipRule('season2', { ...rule, intro: -1 })).toBe(false)
  localStorage.setItem(localStorage.key(0)!, '{')
  expect(loadSkipRule('season2')).toBeNull()
})

it('不足十个百分点的时长差允许套用，差异过大、规则重叠、未知时长均停用', () => {
  expect(fitsDuration(rule, 115)).toBe(true)
  expect(fitsDuration(rule, 140)).toBe(false)
  expect(fitsDuration({ ...rule, duration: 3600 }, 3750)).toBe(false)
  expect(fitsDuration({ ...rule, intro: 108 }, 115)).toBe(false)
  expect(fitsDuration(rule, NaN)).toBe(false)
})

function mockVideo() {
  const video = document.createElement('video')
  Object.defineProperties(video, {
    paused: { value: false, writable: true },
    duration: { value: 125, writable: true },
    pause: { value: vi.fn() },
  })
  return video
}

it('只跳过一次片头，主动回看不受干扰，关闭连播时在本集结尾暂停', () => {
  const video = mockVideo()
  const notify = vi.fn()
  const unlisten = listenForSkips(video, rule, false, notify)
  video.dispatchEvent(new Event('playing'))
  expect(video.currentTime).toBe(12)
  video.currentTime = 5
  video.dispatchEvent(new Event('timeupdate'))
  expect(video.currentTime).toBe(5)
  video.currentTime = 111
  video.dispatchEvent(new Event('timeupdate'))
  expect(video.currentTime).toBe(111)
  video.currentTime = 115
  video.dispatchEvent(new Event('timeupdate'))
  expect(video.currentTime).toBe(125)
  expect(video.pause).toHaveBeenCalledTimes(1)
  expect(notify).toHaveBeenCalledTimes(2)
  unlisten()
})

it('允许连播时跳至本集结尾，停用后不再响应时间更新', () => {
  const video = mockVideo()
  const unlisten = listenForSkips(video, rule, true, vi.fn())
  video.currentTime = 118
  video.dispatchEvent(new Event('timeupdate'))
  expect(video.currentTime).toBe(125)
  expect(video.pause).not.toHaveBeenCalled()
  unlisten()
  const stop = listenForSkips(video, rule, true, vi.fn())
  stop()
  video.currentTime = 1
  video.dispatchEvent(new Event('playing'))
  expect(video.currentTime).toBe(1)
})

it('暂停和时长差异过大时不移动进度', () => {
  const video = mockVideo()
  const unlisten = listenForSkips(video, rule, true, vi.fn())
  Object.assign(video, { paused: true })
  video.currentTime = 1
  video.dispatchEvent(new Event('timeupdate'))
  expect(video.currentTime).toBe(1)
  Object.assign(video, { paused: false, duration: 240 })
  video.currentTime = 238
  video.dispatchEvent(new Event('timeupdate'))
  expect(video.currentTime).toBe(238)
  unlisten()
})
