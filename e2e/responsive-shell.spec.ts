import { expect, test, type Page } from '@playwright/test'

// 主壳层四个核心页面（CMS 模式、无数据时的确定性空状态）
const CORE_PAGES = [
  { path: '/', content: '暂无视频源' },
  { path: '/search', placeholder: '搜索电影、剧集...' },
  { path: '/favorites', content: '暂无收藏内容' },
  { path: '/history', content: '暂无观看历史' },
] as const

const SIDEBAR_ITEMS = [
  { name: '主页', path: '/', urlPattern: /\/$/ },
  // /search 挂载后会自行归一化 mode 参数，允许查询串；其余路由严格匹配尾部，防参数串页回归
  { name: '搜索中心', path: '/search', urlPattern: /\/search(\?.*)?$/ },
  { name: '收藏夹', path: '/favorites', urlPattern: /\/favorites$/ },
  { name: '观看记录', path: '/history', urlPattern: /\/history$/ },
] as const

async function expectNoDocumentOverflow(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    )
    .toBe(0)
}

test('核心页面在各端渲染空状态且无横向溢出', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })

  for (const corePage of CORE_PAGES) {
    await page.goto(corePage.path)
    if ('placeholder' in corePage) {
      await expect(page.getByPlaceholder(corePage.placeholder)).toBeVisible()
    } else {
      await expect(page.getByText(corePage.content, { exact: true })).toBeVisible()
    }
    await expectNoDocumentOverflow(page)
  }
})

test('主导航壳层：三端均可达核心页面与设置', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.goto('/')
  const trigger = page.getByRole('button', { name: 'Toggle Sidebar' })
  await expect(trigger).toBeVisible()

  if (test.info().project.name === 'mobile') {
    // 移动端：侧边栏收起为抽屉，抽屉内导航并自动关闭
    const drawer = page.getByRole('dialog', { name: 'Sidebar' })
    await expect(drawer).toBeHidden()

    await trigger.click()
    await expect(drawer).toBeVisible()
    for (const item of SIDEBAR_ITEMS) {
      await expect(drawer.getByRole('link', { name: item.name, exact: true })).toBeVisible()
    }

    await drawer.getByRole('link', { name: '收藏夹', exact: true }).click()
    await expect(drawer).toBeHidden()
    await expect(page).toHaveURL(/\/favorites$/)
    await expect(page.getByText('暂无收藏内容', { exact: true })).toBeVisible()

    await trigger.click()
    await expect(drawer).toBeVisible()
    await drawer.getByRole('link', { name: /设置/ }).click()
    await expect(page).toHaveURL(/\/settings\/source$/)
    await expect(page.getByRole('region', { name: '视频源列表' })).toBeVisible()
    await expectNoDocumentOverflow(page)
    return
  }

  // 桌面/平板：侧边栏常驻，折叠为图标栏，展开后逐页导航并高亮当前项
  const sidebar = page.locator('[data-slot="sidebar"]')
  await expect(sidebar).toBeVisible()
  await expect(sidebar).toHaveAttribute('data-state', 'collapsed')

  await trigger.click()
  await expect(sidebar).toHaveAttribute('data-state', 'expanded')

  for (const item of SIDEBAR_ITEMS.slice(1)) {
    const link = sidebar.getByRole('link', { name: item.name, exact: true })
    await link.click()
    await expect(page).toHaveURL(item.urlPattern)
    await expect(link).toHaveAttribute('data-mactive', 'true')
  }
  await expect(page.getByText('暂无观看历史', { exact: true })).toBeVisible()
  await expectNoDocumentOverflow(page)

  await sidebar.getByRole('link', { name: /设置/ }).click()
  await expect(page).toHaveURL(/\/settings\/source$/)
  await expect(page.getByRole('region', { name: '视频源列表' })).toBeVisible()
})
