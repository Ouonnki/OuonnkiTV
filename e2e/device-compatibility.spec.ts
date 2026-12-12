import { expect, test } from '@playwright/test'

test('缺少新版内置方法的设备可以打开应用并使用搜索', async ({ page }) => {
  await page.addInitScript(() => {
    for (const [object, name] of [
      [Array.prototype, 'at'], [String.prototype, 'at'], [Array.prototype, 'flatMap'],
      [Array.prototype, 'flat'], [Object, 'hasOwn'], [Object, 'fromEntries'], [Promise, 'allSettled'],
    ] as const) Reflect.deleteProperty(object, name)
    const match = window.matchMedia.bind(window)
    window.matchMedia = query => {
      const result = match(query)
      Object.defineProperty(result, 'addEventListener', { value: undefined })
      return result
    }
  })
  await page.goto('/search?mode=direct')
  const search = page.getByPlaceholder('搜索电影、剧集...')
  await expect(search).toBeVisible({ timeout: 15000 })
  await search.fill('测试')
  await search.press('Enter')
  await expect(page.getByText('暂无启用的视频源，请先在设置中添加或启用视频源')).toBeVisible()
  await expect(page.locator('#startup-help')).toBeHidden()
})

test('旧内核无法加载应用时显示浏览器升级建议', async ({ page }) => {
  await page.addInitScript(() => { Reflect.deleteProperty(window, 'ResizeObserver') })
  await page.route('**/src/app/main.tsx*', route => route.abort())
  await page.goto('/')
  await expect(page.locator('#startup-help')).toContainText('Android System WebView')
  await expect(page.getByRole('button', { name: '重新加载' })).toBeVisible()
})
