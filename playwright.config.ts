import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  outputDir: '.playwright-artifacts',
  fullyParallel: true,
  // CI 共享 runner 上偶发资源型超时（如播放页 5s 内未渲染完）不整管线翻红；报告中标 flaky
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  webServer: {
    command: 'pnpm dev --port 5173 --strictPort',
    env: { OUONNKI_E2E: '1' },
    url: 'http://localhost:5173',
    reuseExistingServer: true,
    timeout: 120_000,
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], channel: 'chromium' },
    },
    {
      name: 'tablet',
      // 820px 宽度 ≥768px 侧边栏断点，平板走侧边栏而非抽屉；isMobile 关闭避免 chromium 移动端视口缩放干扰
      use: {
        channel: 'chromium',
        viewport: { width: 820, height: 1180 },
        deviceScaleFactor: 2,
        hasTouch: true,
        isMobile: false,
      },
    },
    {
      name: 'mobile',
      use: { ...devices['Pixel 5'], channel: 'chromium' },
    },
  ],
})
