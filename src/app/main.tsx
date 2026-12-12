import './compatibility'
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
import { startOfflineShell } from '@/offline/register'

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

if (import.meta.env.PROD && !startOfflineShell()) {
  createRoot(root).render(
    <main className="mx-auto max-w-lg space-y-4 p-6">
      <h1 className="text-lg font-semibold">无法读取站点配置</h1>
      <p>请检查网络连接，或确认站点已部署 runtime-config.js。</p>
      <button className="rounded-md border px-4 py-2" onClick={() => location.reload()}>重新加载</button>
    </main>,
  )
} else {
  createRoot(root).render(import.meta.env.DEVELOPMENT ? <StrictMode>{app}</StrictMode> : app)
  if (!import.meta.env.PROD) void initSync()
}
