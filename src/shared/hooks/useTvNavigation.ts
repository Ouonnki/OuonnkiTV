import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router'
import {
  findBookmarkTarget,
  firstRemoteTarget,
  focusRemote,
  nextRemoteTarget,
  remoteAction,
  remoteKeyReserved,
} from '@/shared/lib/tvNavigation'
import './tvNavigation.css'

interface Bookmark {
  href: string
  occurrence: number
  top: number
  cardKey?: string
}

const findLinks = (viewport: HTMLElement, href: string) =>
  Array.from(viewport.querySelectorAll<HTMLAnchorElement>('a[href]')).filter(
    link => link.href === href,
  )

/** UI 和请求都可能晚于路由切换。只在目标路由的新内容中恢复焦点。 */
function waitForTarget(viewport: HTMLElement, path: string, mark?: Bookmark) {
  let frame = 0
  const observer = new MutationObserver(schedule)
  const timer = window.setTimeout(stop, 15000)
  function stop() {
    observer.disconnect()
    cancelAnimationFrame(frame)
    clearTimeout(timer)
  }
  function restore() {
    frame = 0
    if (viewport.querySelector<HTMLElement>('[data-tv-route]')?.dataset.tvRoute !== path) return
    if (mark) {
      // 逐页加载的列表需要先滚动，才会请求上次选片所在的页。
      viewport.scrollTop = mark.top
      const link = findBookmarkTarget(viewport, mark)
      if (!link || !link.getClientRects().length) return
      link.focus({ preventScroll: true })
      viewport.scrollTop = mark.top
    } else {
      const target = viewport.querySelector<HTMLElement>('[data-tv-player],[data-tv-play]')
      if (!target) return
      focusRemote(target, viewport)
    }
    stop()
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(restore)
  }
  observer.observe(viewport, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['href', 'data-tv-route'],
  })
  schedule()
  return stop
}

function togglePlayback(target: HTMLElement) {
  const video = target.querySelector('video')
  if (!video) return
  if (video.paused) void video.play().catch(() => {})
  else video.pause()
}

export function useTvNavigation() {
  const { pathname, key } = useLocation()
  const navigate = useNavigate()
  const bookmarks = useRef(new Map<string, Bookmark>())
  const active = useRef(false)
  const previousPath = useRef(pathname)

  useEffect(() => {
    const viewport = document.querySelector<HTMLElement>(
      '[data-main-scroll-area] [data-slot="scroll-area-viewport"]',
    )
    if (!viewport) return
    const mark = bookmarks.current.get(key)
    const enteringPlayer =
      pathname.startsWith('/play/') && !previousPath.current.startsWith('/play/')
    previousPath.current = pathname
    const restore =
      active.current && (mark || enteringPlayer || pathname.startsWith('/media/'))
        ? waitForTarget(viewport, pathname, mark)
        : undefined
    let nativePlayer = false
    let frame = 0

    function leave() {
      active.current = false
      restore?.()
      cancelAnimationFrame(frame)
      delete document.documentElement.dataset.tvActive
    }
    function pointer(event: Event) {
      nativePlayer =
        event.target instanceof Element && Boolean(event.target.closest('[data-tv-player]'))
      leave()
    }

    function handle(event: KeyboardEvent) {
      if (event.key === 'Tab') {
        nativePlayer = false
        leave()
        return
      }
      if (
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.shiftKey ||
        event.isComposing
      )
        return
      const action = remoteAction(event)
      if (!action || !viewport) return
      const focused = document.activeElement
      if (!(focused instanceof HTMLElement) || remoteKeyReserved(focused)) return
      // 分区内的左右键由 tablist 自己切换，遥控器仍可用上下键离开。
      if (focused.matches('[role="tab"]') && (action === 'ArrowLeft' || action === 'ArrowRight')) return
      // 点击过播放器后保留 Artplayer 的快进和音量键，直到焦点离开播放区。
      if (nativePlayer && (focused === document.body || focused.closest('[data-tv-player]'))) return
      if (!active.current && (action === 'back' || action === 'confirm')) return

      const consume = () => {
        event.preventDefault()
        event.stopPropagation()
      }
      if (action === 'back') {
        const canGoBack = window.history.state?.idx > 0
        if (!canGoBack && pathname === '/') return
        consume()
        if (event.repeat) return
        restore?.()
        if (canGoBack) navigate(-1)
        else navigate('/', { replace: true })
        return
      }

      if (viewport.querySelector<HTMLElement>('[data-tv-route]')?.dataset.tvRoute !== pathname)
        return
      if (action === 'confirm') {
        if (focused === document.body) return
        if (focused instanceof HTMLAnchorElement && viewport.contains(focused)) {
          const positions = bookmarks.current
          if (positions.size >= 30) positions.delete(positions.keys().next().value!)
          positions.set(key, {
            href: focused.href,
            occurrence: findLinks(viewport, focused.href).indexOf(focused),
            cardKey: focused.dataset.tvCardKey,
            top: viewport.scrollTop,
          })
        }
        if (focused.hasAttribute('data-tv-player')) {
          consume()
          if (!event.repeat) togglePlayback(focused)
          return
        }
        // 普通 Enter 交由原生控件处理，自定义遥控器确认键才模拟点击。
        if (event.key !== 'Enter') {
          consume()
          if (!event.repeat) focused.click()
        }
        const panel = focused.dataset.tvPanel
        if (panel && focused.getAttribute('aria-expanded') === 'false') {
          frame = requestAnimationFrame(() => {
            const selector = panel === 'episodes' ? '[data-tv-episode]' : '[data-tv-source]'
            const current = viewport.querySelector<HTMLElement>(selector + '[aria-current="true"]')
            if (current) focusRemote(current, viewport)
          })
        }
        return
      }

      if (
        !active.current &&
        focused !== document.body &&
        focused !== viewport &&
        !focused.hasAttribute('data-tv-player')
      )
        return
      active.current = true
      document.documentElement.dataset.tvActive = ''
      const next =
        focused === document.body || focused === viewport
          ? firstRemoteTarget(viewport)
          : nextRemoteTarget(focused, action, viewport)
      if (next) {
        restore?.()
        consume()
        focusRemote(next, viewport)
      }
    }

    window.addEventListener('keydown', handle, true)
    window.addEventListener('pointerdown', pointer, true)
    return () => {
      restore?.()
      cancelAnimationFrame(frame)
      window.removeEventListener('keydown', handle, true)
      window.removeEventListener('pointerdown', pointer, true)
    }
  }, [key, pathname, navigate])

  useEffect(
    () => () => {
      delete document.documentElement.dataset.tvActive
    },
    [],
  )
}
