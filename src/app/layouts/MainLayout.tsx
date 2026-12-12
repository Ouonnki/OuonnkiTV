import Navigation from '@/shared/components/Navigation'
import { SidebarProvider, SidebarInset } from '@/shared/components/ui/sidebar'
import SideBar from '@/shared/components/SideBar'
import { ScrollArea } from '@/shared/components/ui/scroll-area'
import { CustomAnimatedOutlet } from '@/shared/components/AnimatedOutlet'
import BackToTopButton from '@/shared/components/BackToTopButton'
import { Surface, UpdateBanner } from '@/shared/components/common'
import { lazy, Suspense, useEffect, useState } from 'react'
import { APP_VERSION, shouldShowReleaseNotes, useUpdateStore } from '@/shared/store/updateStore'
import { useSettingStore } from '@/shared/store/settingStore'
import { useApiStore } from '@/shared/store/apiStore'
import { useSubscriptionStore } from '@/shared/store/subscriptionStore'
import { useSubscriptionAutoRefresh } from '@/shared/hooks/useSubscriptionAutoRefresh'
import { useTvNavigation } from '@/shared/hooks/useTvNavigation'
import { useScrollChromeVisibility } from '@/shared/hooks'
import { useLocation } from 'react-router'
import { getInitialContentConfigId } from '@/shared/config/runtimeEnv'
import { accountKey, isMember } from '@/shared/lib/household'
import { SeriesUpdateTracker } from '@/features/history/hooks/useSeriesUpdates'

const UpdateModal = lazy(() => import('@/shared/components/UpdateModal'))

export default function MainLayout() {
  useTvNavigation()
  const { lastSeenVersion, markSeen, setChangelogOpen } = useUpdateStore()
  const { system } = useSettingStore()
  const { initializeEnvSources } = useApiStore()
  const { initializeEnvSubscriptions } = useSubscriptionStore()
  const location = useLocation()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const isChromeVisible = useScrollChromeVisibility({
    enabled: system.isScrollChromeAnimationEnabled,
    scrollRootSelector: '[data-main-scroll-area]',
    resetKey: location.pathname,
  })

  // 订阅源自动刷新
  useSubscriptionAutoRefresh()

  // 初始化逻辑 (从 MyRouter 迁移)
  useEffect(() => {
    if (isMember()) return
    const initialContentConfigId = getInitialContentConfigId()
    const needsInitialization =
      localStorage.getItem(accountKey('initialContentConfigId')) !== initialContentConfigId
    if (needsInitialization) {
      const initialize = async () => {
        await initializeEnvSources()
        await initializeEnvSubscriptions()
        localStorage.setItem(accountKey('initialContentConfigId'), initialContentConfigId)
      }
      void initialize()
    }
  }, [initializeEnvSources, initializeEnvSubscriptions])

  // 发布说明检查：首访静默记录当前版本；部署更新后的首次访问弹发布说明
  useEffect(() => {
    if (lastSeenVersion === null) {
      markSeen(APP_VERSION)
      return
    }
    if (shouldShowReleaseNotes(APP_VERSION, lastSeenVersion) && system.isUpdateLogEnabled) {
      setChangelogOpen(true)
    }
    // 仅需在挂载时执行一次，依赖省略避免重复触发
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <SidebarProvider
      open={sidebarOpen}
      onOpenChange={setSidebarOpen}
      style={
        {
          '--sidebar-top': '4rem',
        } as React.CSSProperties
      }
      className="flex h-dvh flex-col overflow-hidden"
    >
      <SeriesUpdateTracker />
      <Navigation
        hidden={!isChromeVisible}
        enableScrollAnimation={system.isScrollChromeAnimationEnabled}
      />
      <div className="flex flex-1 overflow-hidden">
        <SideBar
          hidden={!isChromeVisible}
          enableScrollAnimation={system.isScrollChromeAnimationEnabled}
        />
        <SidebarInset className="h-full overflow-hidden">
          <div className="flex h-full flex-col gap-2 p-2 md:pl-1">
            {/* 上游更新横幅与内容卡同列：对齐内容列左右缘，避开 sticky 侧栏 */}
            <UpdateBanner />
            <Surface className="relative min-h-0 flex-1 py-2">
              <ScrollArea data-main-scroll-area className="h-full rounded-lg px-2">
                <CustomAnimatedOutlet
                  routeKey={pathname => {
                    if (pathname === '/settings' || pathname.startsWith('/settings/')) return '/settings'
                    // 同一作品切换 CMS 源时保留播放器中的已验证详情和待恢复进度。
                    if (pathname.startsWith('/play/cms/')) return '/play/cms'
                    return pathname
                  }}
                />
                <Suspense fallback={null}>
                  <UpdateModal />
                </Suspense>
              </ScrollArea>
              <BackToTopButton scrollRootSelector="[data-main-scroll-area]" />
            </Surface>
          </div>
        </SidebarInset>
      </div>
    </SidebarProvider>
  )
}
