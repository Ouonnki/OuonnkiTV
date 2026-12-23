import { useLocation } from 'react-router'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  SidebarGroupLabel,
  SidebarHeader,
  useSidebar,
} from '@/shared/components/ui/sidebar'
import { NavLink } from 'react-router'
import { motion } from 'framer-motion'
import { Home, Search, Clapperboard, Star, History, Settings, Tv } from 'lucide-react'
import { useLiveSettings } from '@/features/live/liveSettings'
import { OkiLogo } from '@/shared/components/icons'
import { APP_VERSION } from '@/shared/store/updateStore'
import { cn } from '@/shared/lib'

interface SideBarProps {
  className?: string
  collapsibleMode?: 'icon' | 'offcanvas'
  hidden?: boolean
  enableScrollAnimation?: boolean
}

export default function SideBar({
  className,
  collapsibleMode = 'icon',
  hidden = false,
  enableScrollAnimation = false,
}: SideBarProps) {
  const location = useLocation()
  const live = useLiveSettings(state => state.enabled)
  const { isMobile, setOpenMobile } = useSidebar()

  const handleNavLinkClick = () => {
    if (isMobile) {
      setOpenMobile(false)
    }
  }

  // Menu items.
  const items = {
    header: [],
    content: [
      {
        title: '主页',
        url: '/',
        icon: Home,
      },
      {
        title: '搜索中心',
        url: '/search',
        icon: Search,
      },
      {
        title: '源浏览器',
        url: '/browse',
        icon: Clapperboard,
      },
      ...(live ? [{ title: '直播', url: '/live', icon: Tv }] : []),
      {
        title: '收藏夹',
        url: '/favorites',
        icon: Star,
      },
      {
        title: '观看记录',
        url: '/history',
        icon: History,
      },
    ],
    footer: [
      {
        title: '设置',
        url: '/settings',
        icon: Settings,
      },
    ],
  }
  // /continue-watching 是 /history 的别名路由，侧栏高亮归一到「观看记录」
  const isItemActive = (url: string) => {
    if (location.pathname === url) return true
    return url === '/history' && location.pathname === '/continue-watching'
  }

  // 获取版本信息
  // 版本号由 package.json 构建期注入
  return (
    <Sidebar
      className={cn(
        '[&_[data-slot=sidebar-container]]:translate-x-0 [&_[data-slot=sidebar-container]]:opacity-100 [&_[data-slot=sidebar-container]]:transform-gpu [&_[data-slot=sidebar-container]]:will-change-[transform,opacity,top]',
        enableScrollAnimation
          ? '[&_[data-slot=sidebar-container]]:transition-[transform,opacity,top] [&_[data-slot=sidebar-container]]:duration-220 [&_[data-slot=sidebar-container]]:ease-out'
          : '[&_[data-slot=sidebar-container]]:transition-none',
        enableScrollAnimation
          ? '[&_[data-slot=sidebar-inner]]:transition-opacity [&_[data-slot=sidebar-inner]]:duration-200'
          : '[&_[data-slot=sidebar-inner]]:transition-none',
        hidden &&
          '[&_[data-slot=sidebar-container]]:pointer-events-none [&_[data-slot=sidebar-container]]:-translate-x-full [&_[data-slot=sidebar-container]]:opacity-0 [&_[data-slot=sidebar-inner]]:opacity-0',
        className,
      )}
      variant="floating"
      collapsible={collapsibleMode}
    >
      <SidebarHeader className="sm:hidden">
        <NavLink to="/" className="flex items-center" onClick={handleNavLinkClick}>
          <div className="flex items-end">
            <div>
              <OkiLogo />
            </div>
            <p className="text-accent-foreground text-lg font-bold">OUONNKI TV</p>
          </div>
        </NavLink>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>主菜单</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu className="gap-2">
              {items.content.map(item => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton asChild>
                    <NavLink
                      to={item.url}
                      onClick={handleNavLinkClick}
                      className="group data-[mactive=true]:text-sidebar-primary-foreground relative h-10 overflow-visible"
                      data-mactive={isItemActive(item.url)}
                    >
                      {isItemActive(item.url) && (
                        <motion.div
                          layoutId="sidebar-selected-item"
                          className="bg-sidebar-primary absolute top-0 left-0 h-full w-full rounded-md"
                          transition={{
                            type: 'spring',
                            stiffness: 300,
                            damping: 30,
                          }}
                        />
                      )}
                      <item.icon className="z-1" />
                      <span className="z-1">{item.title}</span>
                    </NavLink>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          {items.footer.map(item => (
            <SidebarMenuItem key={item.title}>
              <SidebarMenuButton asChild>
                <NavLink to={item.url} onClick={handleNavLinkClick}>
                  <item.icon />
                  <span className="flex w-full items-center justify-between">
                    <span>{item.title}</span>
                    <span className="text-muted-foreground text-xs">v{APP_VERSION}</span>
                  </span>
                </NavLink>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}
