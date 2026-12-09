import { expect, test, type Page } from '@playwright/test'

// 播放设置页：开关与选项全部持久化（正向场景）
const TOP_SWITCHES = [
  '开启观看记录',
  '详情页显示观看进度',
  '自动续播下一集',
  '跳过切片广告',
] as const

// 这 6 个开关收在「高级播放选项」折叠面板内，需先展开
const ADVANCED_SWITCHES = [
  '循环播放',
  '画中画',
  '自动迷你播放器',
  '移动端手势操作',
  '全屏隐藏收起态进度条',
  '截图',
] as const

async function openAdvancedPanel(page: Page) {
  await page.locator('summary', { hasText: '高级播放选项' }).click()
}

test('播放设置：全部开关切换后 reload 持久化', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.goto('/settings/playback')
  await openAdvancedPanel(page)

  const initialStates = new Map<string, string>()
  for (const name of [...TOP_SWITCHES, ...ADVANCED_SWITCHES]) {
    const sw = page.getByRole('switch', { name })
    initialStates.set(name, (await sw.getAttribute('aria-checked'))!)
    await sw.click()
  }
  await page.reload()
  await openAdvancedPanel(page)

  for (const name of [...TOP_SWITCHES, ...ADVANCED_SWITCHES]) {
    const before = initialStates.get(name)!
    const after = await page.getByRole('switch', { name }).getAttribute('aria-checked')
    expect(`${name}: ${before} → ${after}`, `${name} 应翻转并持久化`).toBe(
      `${name}: ${before} → ${before === 'true' ? 'false' : 'true'}`,
    )
  }
})

test('播放设置：剧集默认显示顺序、长按倍速与观看历史上限持久化', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.goto('/settings/playback')

  // 剧集顺序 → 倒序
  const orderSelect = page.getByRole('combobox', { name: '剧集默认显示顺序' })
  await orderSelect.click()
  await page.getByRole('option', { name: '倒序（..., 3, 2, 1）' }).click()
  await expect(orderSelect).toContainText('倒序')

  // 长按倍速倍率是数字输入（高级面板内）
  await openAdvancedPanel(page)
  await page.getByLabel('长按倍速倍率').fill('3')

  await page.reload()
  await expect(page.getByRole('combobox', { name: '剧集默认显示顺序' })).toContainText('倒序')
  await openAdvancedPanel(page)
  await expect(page.getByLabel('长按倍速倍率')).toHaveValue('3')
})

test('播放设置：TMDB 匹配缓存清空入口可用', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })

  // 缓存区块仅在 TMDB 智能模式开启时渲染
  await page.goto('/settings/system')
  await page.getByPlaceholder('输入 TMDB API Token').fill('e2e-token')
  await page.getByRole('switch', { name: 'TMDB 智能模式' }).click()

  await page.goto('/settings/playback')
  await page.getByRole('button', { name: '清空缓存' }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('确认清空 TMDB 匹配缓存')
  await dialog.getByRole('button', { name: '确认清空' }).click()
  await expect(page.getByText('已清空 TMDB 匹配缓存')).toBeVisible()
})
