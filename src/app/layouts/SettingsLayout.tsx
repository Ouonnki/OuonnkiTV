import { useEffect, useRef } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'
import { FolderCog, Info, ListVideo, Play, SlidersHorizontal } from 'lucide-react'
import { useDocumentTitle } from '@/shared/hooks'
import '@/features/settings/settings.css'

const settingsModules = [
  { name: '视频源', icon: ListVideo, path: '/settings/source' },
  { name: '播放', icon: Play, path: '/settings/playback' },
  { name: '系统', icon: SlidersHorizontal, path: '/settings/system' },
  { name: '个人配置', icon: FolderCog, path: '/settings/profile' },
  { name: '关于', icon: Info, path: '/settings/about' },
]

export default function SettingsLayout() {
  const { pathname } = useLocation()
  const canvas = useRef<HTMLDivElement>(null)
  const activeModule = settingsModules.find(module => module.path === pathname)
  useDocumentTitle(`${activeModule?.name ?? '偏好'} - 设置`)

  useEffect(() => {
    canvas.current?.closest('[data-slot="scroll-area-viewport"]')?.scrollTo({ top: 0 })
  }, [pathname])

  return (
    <div ref={canvas} className="settings-canvas bg-background text-foreground">
      <header className="border-border bg-background sr-only border-b lg:not-sr-only lg:sticky lg:top-0 lg:z-20">
        <div className="mx-auto flex min-h-14 max-w-6xl items-center px-8">
          <h1 className="text-lg font-semibold">设置</h1>
        </div>
      </header>
      <div className="mx-auto max-w-6xl px-3 pb-8 sm:px-5 lg:grid lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-10 lg:px-8 lg:pt-10">
        <nav
          aria-label="设置分类"
          className="border-border bg-background sticky top-0 z-10 -mx-3 mb-5 grid grid-cols-[1fr_.85fr_.85fr_1.25fr_.85fr] gap-1 border-b px-3 pt-1 pb-2 sm:-mx-5 sm:px-5 lg:top-20 lg:mx-0 lg:mb-0 lg:flex lg:flex-col lg:self-start lg:border-0 lg:p-0"
        >
          {settingsModules.map(({ name, icon: Icon, path }) => (
            <NavLink
              key={path}
              to={path}
              end
              className="settings-category text-muted-foreground hover:bg-muted hover:text-[var(--settings-highlight)] focus-visible:ring-ring relative flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-md pb-1 text-[13px] leading-tight font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-inset lg:min-h-11 lg:flex-row lg:justify-start lg:gap-2.5 lg:px-3 lg:pb-0 lg:text-sm"
            >
              <Icon aria-hidden="true" className="size-4 shrink-0" />
              {name}
            </NavLink>
          ))}
        </nav>
        <div className="settings-content min-w-0">
          <Outlet />
        </div>
      </div>
    </div>
  )
}
