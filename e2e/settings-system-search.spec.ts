import { expect, test } from '@playwright/test'
import { addVideoSource, SOURCE_BASE } from './helpers'

test('系统设置：网络项（代理地址、超时、重试）持久化', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.goto('/settings/system')

  // 代理默认开启
  const proxySwitch = page.getByRole('switch', { name: '启用请求代理' })
  await expect(proxySwitch).toHaveAttribute('aria-checked', 'true')

  await page.getByLabel('代理地址').fill('http://proxy.e2e.example:7890')
  await page.getByLabel('默认超时时间（ms）').fill('5000')
  await page.getByLabel('默认重试次数').fill('2')

  await page.reload()
  await expect(page.getByLabel('代理地址')).toHaveValue('http://proxy.e2e.example:7890')
  await expect(page.getByLabel('默认超时时间（ms）')).toHaveValue('5000')
  await expect(page.getByLabel('默认重试次数')).toHaveValue('2')

  // 关闭代理并持久化
  await proxySwitch.click()
  await expect(proxySwitch).toHaveAttribute('aria-checked', 'false')
  await page.reload()
  await expect(proxySwitch).toHaveAttribute('aria-checked', 'false')

  // 重新打开并持久化
  await proxySwitch.click()
  await page.reload()
  await expect(proxySwitch).toHaveAttribute('aria-checked', 'true')
})

test('系统设置：搜索历史开关生效于搜索页', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.goto('/settings/system')

  // 产生一条搜索历史
  await page.goto('/settings/source')
  await addVideoSource(page, '搜索设置源', SOURCE_BASE)
  await page.goto('/search?mode=direct')
  const input = page.getByPlaceholder('搜索电影、剧集...')
  await input.fill('开关验证词')
  await input.press('Enter')
  await expect(page).toHaveURL(/q=/)
  await input.locator('xpath=following-sibling::button[1]').click()
  await expect(page.getByRole('button', { name: '开关验证词', exact: true }).first()).toBeVisible()

  // 关闭 显示搜索历史
  await page.goto('/settings/system')
  const showSwitch = page.getByRole('switch', { name: '显示搜索历史' })
  await showSwitch.click()
  await expect(showSwitch).toHaveAttribute('aria-checked', 'false')

  await page.goto('/search?mode=direct')
  await expect(page.getByText('最近搜索', { exact: true })).toBeHidden()

  // 重新打开恢复显示
  await page.goto('/settings/system')
  await page.getByRole('switch', { name: '显示搜索历史' }).click()
  await page.goto('/search?mode=direct')
  await expect(page.getByRole('button', { name: '开关验证词', exact: true }).first()).toBeVisible()
})

test('导航栏主题切换：明暗循环并持久化', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.goto('/')

  // 初始跟随系统（暗色）→ 点一次切亮色
  await page.getByRole('button', { name: '切换到亮色模式' }).click()
  await expect(page.locator('html')).toHaveClass(/light/)
  await page.reload()
  await expect(page.locator('html')).toHaveClass(/light/)

  // 亮色 → 暗色并持久
  await page.getByRole('button', { name: '切换到暗色模式' }).click()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await page.reload()
  await expect(page.locator('html')).toHaveClass(/dark/)
})

test('系统设置：TMDB 开关注释在无 Token 时保持禁用', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.goto('/settings/system')

  const tmdbSwitch = page.getByRole('switch', { name: 'TMDB 智能模式' })
  await expect(tmdbSwitch).toBeDisabled()

  await page.getByPlaceholder('输入 TMDB API Token').fill('e2e-token')
  await expect(tmdbSwitch).toBeEnabled()
})
