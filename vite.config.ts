import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import cascadeLayers from '@csstools/postcss-cascade-layers'
import path from 'node:path'
import pkg from './package.json' with { type: 'json' }
import { proxyMiddleware } from './src/middleware/proxy.dev'
import { offlineShell } from './scripts/offline-shell'

// 开发环境屏蔽 Vercel 分析组件：其 debug 脚本来自外网，被拦截时会在控制台刷连接错误
const stubVercelAnalyticsInDev = (): Plugin => ({
  name: 'stub-vercel-analytics-in-dev',
  apply: 'serve',
  enforce: 'pre',
  resolveId(id) {
    if (id === '@vercel/analytics/react' || id === '@vercel/speed-insights/react') {
      return `\0virtual:${id}`
    }
  },
  load(id) {
    if (id.startsWith('\0virtual:@vercel/')) {
      return 'export const Analytics = () => null\nexport const SpeedInsights = () => null'
    }
  },
})

// https://vite.dev/config/
export default defineConfig({
  envPrefix: 'OKI_',
  // 浏览器用例使用模拟源，避免读取开发者的 .env 和自动启用 TMDB。
  envDir: process.env.OUONNKI_E2E === '1' ? false : undefined,
  css: { postcss: { plugins: [cascadeLayers()] } },
  // 版本唯一真值源是 package.json，构建期注入，运行期只读
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  resolve: {
    conditions: ['development'],
    alias: {
      '@': path.resolve(process.cwd(), 'src'),
    },
  },
  plugins: [stubVercelAnalyticsInDev(), react(), tailwindcss(), proxyMiddleware(), offlineShell()],
  build: {
    // 优化构建性能
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return

          // 核心框架
          if (id.includes('/react/') || id.includes('/react-dom/') || id.includes('/react-router/')) {
            return 'react-vendor'
          }

          // 播放器相关（拆分大包，避免单 chunk 过大）
          if (id.includes('/artplayer/')) return 'artplayer-vendor'
          if (id.includes('/hls.js/')) return 'hls-vendor'

          // UI 与动效
          if (id.includes('/framer-motion/')) return 'motion-vendor'
          if (id.includes('/@radix-ui/')) return 'radix-vendor'

          // 其他常用库
          if (id.includes('/zustand/')) return 'state-vendor'
          if (id.includes('/tmdb-ts/')) return 'tmdb-vendor'
          if (id.includes('/dayjs/')) return 'dayjs-vendor'
        },
      },
    },
    // 启用 CSS 代码分割
    cssCodeSplit: true,
    // 保持原生 ES 模块和动态导入，降低旧版 Android WebView 的语法要求。
    target: ['chrome66', 'firefox67', 'safari12', 'edge79'],
    // 启用源码映射（用于调试）
    sourcemap: false,
  },
  // 服务器配置
  server: {
    port: 3000,
    strictPort: false,
  },
})
