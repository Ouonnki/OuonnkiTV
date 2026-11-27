import { expect, test, type Locator } from '@playwright/test'

async function expectNoHorizontalOverflow(container: Locator) {
  await expect
    .poll(() => container.evaluate(element => element.scrollWidth - element.clientWidth))
    .toBe(0)
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test(`${viewport.width}px 设置页切换浅色后使用中性色，静帧预览保持深色`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
    await page.goto('/settings/system')

    const canvas = page.locator('.settings-canvas')
    const nav = page.getByRole('navigation', { name: '设置分类' })
    const appearance = page.getByRole('region', { name: '界面外观' })
    await expect(canvas).toHaveCSS('background-color', 'rgb(20, 19, 16)')
    await appearance.getByText('浅色', { exact: true }).click()
    await expect(appearance.getByRole('radio', { name: '浅色' })).toBeChecked()
    await expect(canvas).toHaveCSS('background-color', 'oklch(1 0 0)')
    await expect(appearance.getByText('浅色', { exact: true })).toHaveCSS(
      'background-color',
      'oklch(1 0 0)',
    )
    await expect(nav.getByRole('link', { name: '系统', exact: true })).toHaveCSS(
      'color',
      viewport.width < 1024 ? 'oklch(0.205 0 0)' : 'oklch(0.145 0 0)',
    )
    await expect(page.getByLabel('代理地址')).toHaveCSS('background-color', 'oklch(1 0 0)')

    await nav.getByRole('link', { name: '视频源', exact: true }).click()
    await page.getByRole('button', { name: '添加视频源', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: '添加视频源' })
    await expect(dialog).toHaveCSS('background-color', 'oklch(0.97 0 0)')
    await expect(dialog.getByLabel('视频源名称')).toHaveCSS('background-color', 'oklch(1 0 0)')
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()

    await nav.getByRole('link', { name: '播放', exact: true }).click()
    const preview = page.getByRole('region', { name: '播放器预览' })
    await expect(preview.getByRole('figure')).toHaveCSS('background-color', 'oklch(0.145 0 0)')
    await expect(preview.getByText('静帧预览')).toHaveCSS('color', 'oklch(0.708 0 0)')
    await expectNoHorizontalOverflow(canvas)
    await page.reload()
    await expect(canvas).toHaveCSS('background-color', 'oklch(1 0 0)')
    await nav.getByRole('link', { name: '系统', exact: true }).click()
    await appearance.getByText('跟随系统', { exact: true }).click()
    await expect(canvas).toHaveCSS('background-color', 'rgb(20, 19, 16)')
  })
}

test('窄屏设置分类吸顶，五页无横向溢出，播放预览响应真实偏好', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.goto('/settings/system')

  const nav = page.getByRole('navigation', { name: '设置分类' })
  const viewport = page.locator('[data-main-scroll-area] [data-slot="scroll-area-viewport"]')
  const canvas = page.locator('.settings-canvas')
  await expect(page.getByRole('heading', { name: '系统设置', exact: true })).toBeVisible()
  const chromeToggle = page.getByRole('switch', { name: '滚动收起导航动画' })
  if ((await chromeToggle.getAttribute('aria-checked')) === 'false') await chromeToggle.click()
  await viewport.evaluate(element => (element.scrollTop = 0))
  const initialNavTop = (await nav.boundingBox())!.y
  await viewport.evaluate(element => (element.scrollTop = 480))
  await expect.poll(() => viewport.evaluate(element => element.scrollTop)).toBeGreaterThan(0)
  await expect.poll(async () => (await nav.boundingBox())!.y).toBeCloseTo(initialNavTop, 0)

  for (const [category, heading] of [
    ['视频源', '视频源'],
    ['个人配置', '个人配置'],
    ['关于', '关于'],
    ['系统', '系统设置'],
    ['播放', '播放设置'],
  ]) {
    const link = nav.getByRole('link', { name: category, exact: true })
    await link.click()
    await expect(link).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible()
    await expectNoHorizontalOverflow(nav)
    await expectNoHorizontalOverflow(canvas)
  }

  const preview = page.getByRole('region', { name: '播放器预览' })
  const playbackActions = page.getByRole('region', { name: '播放行为' })
  expect((await preview.boundingBox())!.y).toBeLessThan((await playbackActions.boundingBox())!.y)
  await expect
    .poll(() => preview.getByRole('img').evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0)
  await preview.getByRole('slider', { name: '预览进度' }).fill('19')
  await expect(preview.getByText('0:19 / 0:30')).toBeVisible()
  const defaultVolume = page.getByRole('slider', { name: '默认音量' })
  await defaultVolume.fill('42')
  const mute = preview.getByRole('button', { name: '预览静音' })
  await expect(mute).toContainText('42%')
  await mute.click()
  await expect(mute).toHaveAttribute('aria-pressed', 'true')
  await expect(mute).toContainText('0%')
  await page.reload()
  await expect(defaultVolume).toHaveValue('42')
})

test('桌面视频源台账显示来源和响应，移动端保留真实启停', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.goto('/settings/source')
  await page.getByRole('button', { name: '添加视频源', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '添加视频源' })
  await dialog.getByLabel('视频源名称').fill('响应式测试源')
  await dialog.getByLabel('视频源 URL', { exact: true }).fill('https://example.test/vod')
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await expect(dialog).toBeHidden()

  const register = page.getByRole('region', { name: '视频源列表' })
  const tableHeading = register.getByText('片库接口', { exact: true })
  const sourceUrl = register.getByText('https://example.test/vod', { exact: true })
  await expect(tableHeading).toBeVisible()
  await expect(sourceUrl).toBeVisible()
  await expect(register.getByText('手动添加', { exact: true }).last()).toBeVisible()
  await expect(register.getByText('未检测', { exact: true }).last()).toBeVisible()

  await page.setViewportSize({ width: 390, height: 844 })
  await expect(tableHeading).toBeHidden()
  await expect(sourceUrl).toBeHidden()
  const toggle = register.getByRole('switch', { name: '启用 响应式测试源' })
  await expect(toggle).toBeVisible()
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await expectNoHorizontalOverflow(page.locator('.settings-canvas'))
  await page.reload()
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
})
