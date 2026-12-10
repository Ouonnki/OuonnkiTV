import { expect, test } from '@playwright/test'
import { expectNoDocumentOverflow } from './helpers'

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
})

test('数据同步：服务端未配置时区块显示本地模式', async ({ page }) => {
  // Vite dev 无后端，显式 mock storage-status 契约，保证与真实未配置部署同构
  await page.route('**/api/storage-status', route =>
    route.fulfill({ json: { mode: 'local', configured: false, available: false } }),
  )

  await page.goto('/settings/profile')
  const section = page.getByRole('region', { name: '数据同步' })
  await expect(section).toBeVisible()
  await expect(section.getByText('本地模式', { exact: true })).toBeVisible()
  await expect(section.getByText('登录以同步数据')).toHaveCount(0)
  await expectNoDocumentOverflow(page)
})

test('数据同步：已配置服务端时登录后出现同步成功状态', async ({ page }) => {
  // mock 持久化后端契约：storage-status 可用、无既有会话、服务端数据为空
  await page.route('**/api/storage-status', route =>
    route.fulfill({ json: { mode: 'server', configured: true, available: true } }),
  )
  await page.route('**/api/auth/session', route =>
    route.fulfill({ json: { authenticated: false } }),
  )
  await page.route('**/api/auth/login', route =>
    route.fulfill({ status: 200, json: { user: { id: 'admin', role: 'admin' } } }),
  )
  let putBody: Record<string, unknown> | null = null
  await page.route('**/api/sync', route => {
    // 启动会话先 GET（空服务端），随后 PUT 初始状态成功
    if (route.request().method() === 'GET') {
      return route.fulfill({ json: { empty: true, revision: 0 } })
    }
    putBody = route.request().postDataJSON() as Record<string, unknown>
    return route.fulfill({ status: 200, json: { revision: 1 } })
  })

  await page.goto('/settings/profile')
  const section = page.getByRole('region', { name: '数据同步' })
  const password = section.getByLabel('管理员密码')
  await expect(password).toBeVisible()
  await password.fill('e2e-password')
  await section.getByRole('button', { name: '登录', exact: true }).click()

  // 登录成功 → 已连接徽标 + 同步状态回到已同步，登录表单消失
  await expect(section.getByText('已连接')).toBeVisible()
  await expect(section.getByText('已同步', { exact: true })).toBeVisible()
  await expect(section.getByLabel('管理员密码')).toHaveCount(0)
  await expect(section.getByText('本地模式', { exact: true })).toHaveCount(0)
  await expectNoDocumentOverflow(page)

  // 全量同步范围：上传的状态含设置/视频源/订阅/删除墓碑
  expect(putBody).not.toBeNull()
  expect(typeof (putBody as Record<string, unknown>).settings).toBe('object')
  expect(typeof (putBody as Record<string, unknown>).settingsVersion).toBe('number')
  expect(typeof (putBody as Record<string, unknown>).adFilteringEnabled).toBe('boolean')
  expect(Array.isArray((putBody as Record<string, unknown>).videoSources)).toBe(true)
  expect(Array.isArray((putBody as Record<string, unknown>).subscriptions)).toBe(true)
  expect(Array.isArray((putBody as Record<string, unknown>).tombstones)).toBe(true)
})
