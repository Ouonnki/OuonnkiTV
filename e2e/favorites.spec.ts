import { expect, test, type Page } from '@playwright/test'
import { seedLocalStorage } from './helpers'

const FAVORITES_KEY = 'ouonnki-tv-favorites-store'

/** 造一条 CMS 收藏（favoritesStore persist: ouonnki-tv-favorites-store v2） */
function cmsFavorite(id: string, name: string, watchStatus: string, addedAt: number) {
  return {
    id: `cms_${Buffer.from(`e2e-src::${id}`).toString('base64')}`,
    addedAt,
    updatedAt: addedAt,
    sourceType: 'cms',
    watchStatus,
    tags: [],
    media: {
      vodId: id,
      vodName: name,
      vodPic: '',
      typeName: '电影',
      vodYear: '2026',
      sourceCode: 'e2e-src',
      sourceName: 'E2E 源',
    },
  }
}

async function seedFavorites(page: Page, items: unknown[]) {
  await seedLocalStorage(page, FAVORITES_KEY, { state: { favorites: items }, version: 2 })
}

/** 海报卡整体是 link，accessible name 含片名 */
const card = (page: Page, name: string) => page.getByRole('link', { name: new RegExp(name) })

test('收藏页：状态分类过滤与空态', async ({ page }) => {
  const now = Date.now()
  await seedFavorites(page, [
    cmsFavorite('f1', '收藏·未观看', 'not_watched', now - 3000),
    cmsFavorite('f2', '收藏·正在看', 'watching', now - 2000),
    cmsFavorite('f3', '收藏·已看完', 'completed', now - 1000),
  ])
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.goto('/favorites')

  await expect(page.getByRole('button', { name: /全部/ })).toContainText('3')
  await expect(card(page, '收藏·未观看')).toBeVisible()
  await expect(card(page, '收藏·正在看')).toBeVisible()
  await expect(card(page, '收藏·已看完')).toBeVisible()

  await page.getByRole('button', { name: /正在看/ }).click()
  await expect(card(page, '收藏·未观看')).toHaveCount(0)
  await expect(card(page, '收藏·正在看')).toBeVisible()

  await page.getByRole('button', { name: /已看完/ }).click()
  await expect(card(page, '收藏·已看完')).toBeVisible()
})

test('收藏页：右键菜单更改观看状态并持久化', async ({ page }) => {
  const now = Date.now()
  await seedFavorites(page, [cmsFavorite('f1', '右键状态片', 'not_watched', now)])
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.goto('/favorites')

  await card(page, '右键状态片').click({ button: 'right' })
  await page.getByRole('menuitem', { name: '观看状态' }).hover()
  await page.getByRole('menuitem', { name: /正在看/ }).click()
  await expect(page.getByText('已标记为「正在看」')).toBeVisible()

  await page.reload()
  await page.getByRole('button', { name: /正在看/ }).click()
  await expect(card(page, '右键状态片')).toBeVisible()
})

test('收藏页：编辑模式批量删除', async ({ page }) => {
  const now = Date.now()
  await seedFavorites(page, [
    cmsFavorite('f1', '批量删除甲', 'not_watched', now - 2000),
    cmsFavorite('f2', '批量删除乙', 'not_watched', now - 1000),
    cmsFavorite('f3', '批量删除丙', 'not_watched', now),
  ])
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.goto('/favorites')

  await page.getByRole('button', { name: '编辑', exact: true }).click()
  await expect(page.getByRole('checkbox')).toHaveCount(3)
  // DOM 顺序随默认排序（最近收藏在前）变化，按卡片定位各自 checkbox
  const checkboxOf = (name: string) =>
    card(page, name)
      .locator('xpath=ancestor::div[contains(@class, "relative")][1]')
      .getByRole('checkbox')
  await checkboxOf('批量删除甲').click()
  await checkboxOf('批量删除乙').click()

  const toolbar = page.locator('[aria-label="批量操作"]')
  await toolbar.getByRole('button', { name: '删除选中的 2 项' }).click()

  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('2 个收藏项')
  await dialog.getByRole('button', { name: '确认删除', exact: true }).click()
  await expect(card(page, '批量删除甲')).toHaveCount(0)
  await expect(card(page, '批量删除乙')).toHaveCount(0)

  await page.reload()
  await expect(card(page, '批量删除甲')).toHaveCount(0)
  await expect(card(page, '批量删除乙')).toHaveCount(0)
  await expect(card(page, '批量删除丙')).toBeVisible()
})

test('编辑同名收藏时仍可识别来源和年份，回顶按钮不遮挡删除', async ({ page }) => {
  const now = Date.now()
  const items = Array.from({ length: 24 }, (_, index) => {
    const item = cmsFavorite(String(index), '同名影片', 'not_watched', now - index)
    item.media.sourceName = `片库${index}`
    return item
  })
  await seedFavorites(page, items)
  await page.goto('/favorites')
  await page.getByRole('button', { name: '编辑', exact: true }).click()
  await expect(page.getByText('片库0', { exact: true })).toBeVisible()
  await expect(page.getByText('2026', { exact: true }).first()).toBeVisible()
  await page.getByRole('checkbox', { name: /同名影片 · 片库0 · 2026/ }).click()
  await page.locator('[data-main-scroll-area] [data-slot="scroll-area-viewport"]').first()
    .evaluate(el => { el.scrollTop = el.scrollHeight })
  const remove = page.getByRole('button', { name: '删除选中的 1 项' })
  await expect(remove).toBeInViewport()
  await expect(page.getByRole('button', { name: '回到顶部' })).toHaveCount(0)
  await remove.click()
  await expect(page.getByRole('alertdialog')).toBeVisible()
})

test('收藏页：排序控件按名称排序', async ({ page }) => {
  const now = Date.now()
  await seedFavorites(page, [
    cmsFavorite('f1', '乙片', 'not_watched', now),
    cmsFavorite('f2', '甲片', 'not_watched', now - 1000),
  ])
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.goto('/favorites')

  const sortTrigger = page.getByText('排序', { exact: true }).locator('..').getByRole('combobox')
  await sortTrigger.click()
  await page.getByRole('option', { name: '名称 A-Z' }).click()

  // 网格里两张卡常在同一行（y 相等），断言 DOM 顺序
  const order = await page.evaluate(() =>
    Array.from(document.querySelectorAll('main a'))
      .map(a => a.textContent ?? '')
      .filter(t => t.includes('甲片') || t.includes('乙片')),
  )
  expect(order.findIndex(t => t.includes('甲片'))).toBeLessThan(
    order.findIndex(t => t.includes('乙片')),
  )
})

test('收藏页：右键菜单删除单项（确认弹窗）', async ({ page }) => {
  const now = Date.now()
  await seedFavorites(page, [cmsFavorite('f1', '单项删除片', 'watching', now)])
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.goto('/favorites')

  await card(page, '单项删除片').click({ button: 'right' })
  await page.getByRole('menuitem', { name: /删除收藏/ }).click()

  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: '确认删除', exact: true }).click()
  await expect(page.getByText('已删除收藏')).toBeVisible()
  await expect(card(page, '单项删除片')).toHaveCount(0)
  await page.reload()
  await expect(card(page, '单项删除片')).toHaveCount(0)
})
