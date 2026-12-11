import { expect, test } from '@playwright/test'
import pkg from '../package.json' with { type: 'json' }
import { seedLocalStorage } from './helpers'

const UPDATE_STATE_KEY = 'ouonnki-tv-update-state'

/** zustand persist 的种子数据形状 */
function seedUpdateState(page: import('@playwright/test').Page, state: unknown) {
  return seedLocalStorage(page, UPDATE_STATE_KEY, { state, version: 2 })
}

function readLastSeenVersion(page: import('@playwright/test').Page) {
  return page.evaluate(key => {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    return JSON.parse(raw).state?.lastSeenVersion ?? null
  }, UPDATE_STATE_KEY)
}

test('更新检查：首次访问不弹发布说明并记录当前版本', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.goto('/')

  await expect(page.getByRole('dialog')).toHaveCount(0)
  // 首访静默写入当前运行版本
  await expect.poll(() => readLastSeenVersion(page)).toMatch(/^\d+\.\d+\.\d+$/)
})

test('更新检查：部署更新后的首次访问弹发布说明，关闭后不再出现', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  // 模拟老用户：已看版本低于当前运行版本
  await seedUpdateState(page, { lastSeenVersion: '1.0.0', dismissedUpstream: null })

  // 打开「自动显示更新日志」开关（默认关闭）
  await page.goto('/settings/system')
  const updateSwitch = page.getByRole('switch', { name: '自动显示更新日志' })
  if ((await updateSwitch.getAttribute('aria-checked')) === 'false') {
    await updateSwitch.click()
  }
  await expect(updateSwitch).toHaveAttribute('aria-checked', 'true')

  await page.goto('/')
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('版本日志')

  // 关闭后记录当前版本，刷新不再弹出
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toHaveCount(0)
  await expect.poll(() => readLastSeenVersion(page)).toBe(pkg.version)

  await page.reload()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('更新检查：关于页可手动打开更新日志', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.goto('/settings/about')

  // 按钮可访问名含「更新日志」+「最近更新 …」两段文本，用子串匹配
  await page.getByRole('button', { name: '更新日志' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('版本日志')
})

test('更新检查：配置 manifest 后提示上游新版本，关闭后按版本记忆', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  const manifestUrl = 'https://update.example/manifest.json'
  // 上游假版本必须高于当前运行版本，本地发版后也不会过期
  const upstreamVersion = `${pkg.version.split('.').slice(0, 2).join('.')}.${Number(pkg.version.split('.')[2]) + 1}`
  // 未配置 OKI_UPDATE_MANIFEST_URL 的场景不注入；配置后运行时优先于构建期
  await page.addInitScript(url => {
    globalThis.__OKI_RUNTIME_CONFIG__ = {
      OKI_UPDATE_MANIFEST_URL: url,
    } as Record<string, string>
  }, manifestUrl)
  await page.route(manifestUrl, route =>
    route.fulfill({
      json: {
        schema: 1,
        releases: [
          {
            version: upstreamVersion,
            date: '2026-12-10',
            title: '上游测试版',
            highlights: ['上游新能力'],
          },
        ],
      },
    }),
  )

  await page.goto('/')
  const banner = page.getByRole('status', { name: '上游更新提示' })
  await expect(banner).toBeVisible()
  await expect(banner).toContainText(`v${upstreamVersion}`)

  await banner.getByRole('button', { name: '关闭更新提示' }).click()
  await expect(banner).toHaveCount(0)

  // 刷新后同一版本不再提示
  await page.reload()
  await expect(banner).toHaveCount(0)
})

test('更新检查：上游版本不高于本地时不提示', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  const manifestUrl = 'https://update.example/manifest.json'
  await page.addInitScript(url => {
    globalThis.__OKI_RUNTIME_CONFIG__ = {
      OKI_UPDATE_MANIFEST_URL: url,
    } as Record<string, string>
  }, manifestUrl)
  await page.route(manifestUrl, route =>
    route.fulfill({
      json: {
        schema: 1,
        releases: [
          { version: '2.0.0', date: '2026-12-10', title: '旧版本', highlights: ['x'] },
        ],
      },
    }),
  )

  await page.goto('/')
  await expect(page.getByRole('status', { name: '上游更新提示' })).toHaveCount(0)
})
