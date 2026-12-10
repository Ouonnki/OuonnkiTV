import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@/app/styles/main.css'
import { ThemeProvider } from 'next-themes'
import { MotionConfig } from 'framer-motion'
import AppRouter from './router'
import { Toaster } from '@/shared/components/ui/sonner'
import { TooltipProvider } from '@/shared/components/ui/tooltip'

import { Analytics } from '@vercel/analytics/react'
import { SpeedInsights } from '@vercel/speed-insights/react'
import { getPublicEnv } from '@/shared/config/runtimeEnv'
import { initSync } from '@/shared/sync/syncClient'

const root = document.getElementById('root')!

const app = (
  <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
    <TooltipProvider>
      {/* 尊重系统减少动态偏好：关闭 transform/layout 动画（无障碍正确行为，也消除 e2e 中动画导致的元素不稳定） */}
      <MotionConfig reducedMotion="user">
        <AppRouter />
      </MotionConfig>
      <Toaster richColors position="top-center" />
      {getPublicEnv('OKI_DISABLE_ANALYTICS') !== 'true' && (
        <>
          <Analytics />
          <SpeedInsights />
        </>
      )}
    </TooltipProvider>
  </ThemeProvider>
)

createRoot(root).render(import.meta.env.DEVELOPMENT ? <StrictMode>{app}</StrictMode> : app)

// 启动探测服务端持久化；未配置/不可用保持本地模式，失败不阻塞应用
void initSync()
