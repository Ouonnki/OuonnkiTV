/** 方向键只选择目标半平面内的控件。优先同一行或同一列，再比较边缘距离。 */
export type Direction = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown'
export type RemoteAction = Direction | 'confirm' | 'back'
type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>

export function remoteAction(event: Pick<KeyboardEvent, 'key' | 'keyCode'>): RemoteAction | null {
  switch (event.key) {
    case 'ArrowLeft':
    case 'ArrowRight':
    case 'ArrowUp':
    case 'ArrowDown':
      return event.key
    case 'Enter':
    case 'Accept':
    case 'Select':
    case 'OK':
      return 'confirm'
    case 'Escape':
    case 'Backspace':
    case 'Back':
    case 'BrowserBack':
    case 'GoBack':
      return 'back'
    case 'Unidentified':
    case '': {
      const keys: Record<number, RemoteAction> = {
        4: 'back',
        13: 'confirm',
        19: 'ArrowUp',
        20: 'ArrowDown',
        21: 'ArrowLeft',
        22: 'ArrowRight',
        23: 'confirm',
        37: 'ArrowLeft',
        38: 'ArrowUp',
        39: 'ArrowRight',
        40: 'ArrowDown',
      }
      return keys[event.keyCode] ?? null
    }
    default:
      return null
  }
}

export function directionalScore(from: Box, to: Box, key: Direction) {
  const horizontal = key === 'ArrowLeft' || key === 'ArrowRight'
  const reverse = key === 'ArrowLeft' || key === 'ArrowUp'
  const near = horizontal ? 'left' : 'top'
  const far = horizontal ? 'right' : 'bottom'
  const low = horizontal ? 'top' : 'left'
  const high = horizontal ? 'bottom' : 'right'
  const forward = (to[near] + to[far] - from[near] - from[far]) * (reverse ? -0.5 : 0.5)
  if (forward < 2) return Infinity

  const gap = reverse ? from[near] - to[far] : to[near] - from[far]
  const sideGap = Math.max(from[low] - to[high], to[low] - from[high], 0)
  const offset = Math.abs(to[high] + to[low] - from[high] - from[low]) / 2
  return Math.max(0, gap) + forward / 4 + sideGap * 3 + offset / 2 + (sideGap > 0 ? 120 : 0)
}

export function remoteKeyReserved(target: Element) {
  return Boolean(
    document.fullscreenElement ||
      document.querySelector(
        '[role="dialog"],[role="alertdialog"],[role="listbox"],[role="menu"],.art-fullscreen-web',
      ) ||
      target.closest(
        'input,textarea,select,[contenteditable="true"],[role="textbox"],[role="slider"],video',
      ) ||
      (target.closest('[data-tv-player]') && !target.hasAttribute('data-tv-player')),
  )
}

export interface BookmarkTarget {
  href: string
  occurrence: number
  cardKey?: string
}

/** 同片聚合的默认来源会随并发返回顺序变化，恢复焦点优先使用不随来源改变的作品标识。 */
export function findBookmarkTarget(viewport: HTMLElement, mark: BookmarkTarget) {
  if (mark.cardKey) {
    const keyed = Array.from(
      viewport.querySelectorAll<HTMLAnchorElement>('a[data-tv-card-key]'),
    ).find(link => link.dataset.tvCardKey === mark.cardKey)
    if (keyed) return keyed
  }
  return Array.from(viewport.querySelectorAll<HTMLAnchorElement>('a[href]')).filter(
    link => link.href === mark.href,
  )[mark.occurrence]
}

const candidates = 'a[href],button,[role="button"],[role="link"],[data-tv-player]'

function isAvailable(element: HTMLElement) {
  if (
    element.tabIndex < 0 ||
    element.matches(':disabled,[aria-disabled="true"]') ||
    element.closest('[hidden],[inert],[aria-hidden="true"]')
  )
    return false
  const box = element.getBoundingClientRect()
  if (box.width <= 0 || box.height <= 0) return false
  const style = getComputedStyle(element)
  return style.visibility === 'visible' && style.pointerEvents !== 'none' && style.opacity !== '0'
}

export function firstRemoteTarget(scope: HTMLElement) {
  const viewport = scope.getBoundingClientRect()
  const links = Array.from(
    scope.querySelectorAll<HTMLElement>('[data-tv-player],[data-tv-play],[data-tv-card]'),
  )
  const visible = links.find(item => {
    const rect = item.getBoundingClientRect()
    return (
      rect.bottom > viewport.top &&
      rect.top < viewport.bottom &&
      rect.left < viewport.right &&
      rect.right > viewport.left &&
      isAvailable(item)
    )
  })
  return visible ?? Array.from(scope.querySelectorAll<HTMLElement>(candidates)).find(isAvailable)
}

export function nextRemoteTarget(origin: HTMLElement, direction: Direction, root: HTMLElement) {
  if (origin.hasAttribute('data-tv-player')) {
    // 电视布局中面板在播放器右侧，较窄屏幕中位于播放器下面。
    if (direction === 'ArrowRight') {
      const panel = root.querySelector<HTMLElement>('[data-tv-panel="sources"]')
      if (panel && isAvailable(panel)) return panel
    }
    if (direction === 'ArrowDown' || direction === 'ArrowRight') {
      const active = root.querySelector<HTMLElement>(
        '[data-tv-episode][aria-current=true],[data-tv-source][aria-current=true]',
      )
      if (active && isAvailable(active)) return active
    }
  }
  const from = origin.getBoundingClientRect()
  const carousel = origin.closest('[data-slot="carousel-content"]')
  let target: HTMLElement | undefined
  let best = Infinity
  for (const el of document.querySelectorAll<HTMLElement>(candidates)) {
    if (el === origin || (el.closest('[data-tv-player]') && !el.hasAttribute('data-tv-player')))
      continue
    if (el.closest('[data-main-scroll-area]') && !root.contains(el)) continue
    if (el.hasAttribute('data-tv-secondary') && origin.hasAttribute('data-tv-card')) continue
    if (!isAvailable(el)) continue
    const rect = el.getBoundingClientRect()
    const parent = el.closest('[data-slot="carousel-content"]')
    if (parent && (parent !== carousel || direction === 'ArrowDown' || direction === 'ArrowUp')) {
      const track = parent.getBoundingClientRect()
      if (rect.left >= track.right || rect.right <= track.left) continue
    }
    const score = directionalScore(from, rect, direction)
    if (score < best) {
      target = el
      best = score
    }
  }
  return target
}

export function focusRemote(target: HTMLElement, viewport: HTMLElement) {
  target.focus({ preventScroll: true })
  // 横向轮播放在自己的焦点处理器内滚动，避免改变外部主视口的水平位置。
  const inner = target.closest<HTMLElement>('[data-slot="scroll-area-viewport"]')
  if (inner && inner !== viewport) scrollToItem(target, inner)
  scrollToItem(target, viewport)
}

function scrollToItem(target: HTMLElement, viewport: HTMLElement) {
  if (!viewport.contains(target)) return
  const rect = target.getBoundingClientRect()
  const view = viewport.getBoundingClientRect()
  if (rect.bottom > view.bottom - 6) viewport.scrollTop += rect.bottom - view.bottom + 6
  else if (rect.top < view.top + 6) viewport.scrollTop += rect.top - view.top - 6
}
