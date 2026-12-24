import { expect, it } from 'vitest'
import { directionalScore, findBookmarkTarget, remoteAction, remoteKeyReserved } from './tvNavigation'

const box = (x: number, y: number) => ({ left: x, right: x + 100, top: y, bottom: y + 130 })

it('方向导航排除反方向，优先同列或同行并选择最近的目标', () => {
  const from = box(120, 140)
  const down = (x: number, y: number) => directionalScore(from, box(x, y), 'ArrowDown')
  expect(down(120, 0)).toBe(Infinity)
  expect(down(120, 280)).toBeLessThan(down(0, 270))
  expect(down(120, 280)).toBeLessThan(down(120, 420))
  expect(directionalScore(from, box(0, 140), 'ArrowRight')).toBe(Infinity)
  expect(directionalScore(from, box(0, 140), 'ArrowLeft')).toBeLessThan(Infinity)
})

it('标准确认、返回和遥控器未识别键码正常映射，其他键保持原生行为', () => {
  expect(remoteAction({ key: 'Enter', keyCode: 13 })).toBe('confirm')
  expect(remoteAction({ key: 'BrowserBack', keyCode: 0 })).toBe('back')
  expect(remoteAction({ key: 'Unidentified', keyCode: 23 })).toBe('confirm')
  expect(remoteAction({ key: 'Unidentified', keyCode: 4 })).toBe('back')
  expect(remoteAction({ key: 'Tab', keyCode: 9 })).toBeNull()
})

it('恢复焦点时优先按作品标识匹配，来源默认入口变化仍回到同一张卡片', () => {
  const viewport = document.createElement('div')
  const card = document.createElement('a')
  card.href = '/play/cms/b/1'
  card.dataset.tvCard = ''
  card.dataset.tvCardKey = 'work-1'
  viewport.append(card)
  const target = findBookmarkTarget(viewport, {
    href: 'http://localhost/play/cms/a/1',
    occurrence: 0,
    cardKey: 'work-1',
  })
  expect(target).toBe(card)
})

it('输入、播放器原控件和打开的弹层保留自己的键盘操作', () => {
  const button = document.createElement('button')
  const popup = document.createElement('div')
  popup.setAttribute('role', 'dialog')
  expect(remoteKeyReserved(button)).toBe(false)
  expect(remoteKeyReserved(document.createElement('input'))).toBe(true)
  expect(remoteKeyReserved(document.createElement('video'))).toBe(true)
  document.body.appendChild(popup)
  try {
    expect(remoteKeyReserved(button)).toBe(true)
  } finally {
    popup.remove()
  }
})
