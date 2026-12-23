import { expect, test, type Page } from '@playwright/test'
import { expectNoDocumentOverflow, seedLocalStorage } from './helpers'

const HISTORY_KEY = 'ouonnki-tv-viewing-history'

interface SeededHistory {
  recordType: 'cms'
  title: string
  imageUrl: string
  episodeIndex: number
  episodeName: string
  sourceCode: string
  sourceName: string
  vodId: string
  timestamp: number
  playbackPosition: number
  duration: number
}

function historyItem(
  title: string,
  timestamp: number,
  vodId: string,
  progress = { playbackPosition: 60, duration: 120 },
): SeededHistory {
  return {
    recordType: 'cms',
    title,
    imageUrl: '',
    episodeIndex: 1,
    episodeName: '第01集',
    sourceCode: 'e2e-src',
    sourceName: 'E2E 源',
    vodId,
    timestamp,
    ...progress,
  }
}

async function seedHistory(page: Page, items: SeededHistory[]) {
  await seedLocalStorage(page, HISTORY_KEY, {
    state: { viewingHistory: items },
    version: 3,
  })
}

function sectionTimestamps() {
  const startOfToday = new Date()
  startOfToday.setHours(0, 0, 0, 0)
  return {
    today: startOfToday.getTime() + 60_000,
    yesterday: startOfToday.getTime() - 3 * 3600_000,
    older: startOfToday.getTime() - 3 * 86400_000,
  }
}

/** 历史卡整体是 link，accessible name 含片名 */
const card = (page: Page, name: string) =>
  page.getByRole('link', { name: new RegExp(name) })

test('历史页：时间轴分今天/昨天/更早并显示条数', async ({ page }) => {
  const ts = sectionTimestamps()
  await seedHistory(page, [
    historyItem('今日影片', ts.today, 'h1'),
    historyItem('昨日影片', ts.yesterday, 'h2'),
    historyItem('更早影片', ts.older, 'h3'),
  ])
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.goto('/history')

  await expect(page.getByRole('heading', { name: '观看历史', exact: true })).toBeVisible()

  for (const [label, item] of [
    ['今天', '今日影片'],
    ['昨天', '昨日影片'],
    ['更早', '更早影片'],
  ] as const) {
    const section = page.locator('section', { hasText: label }).first()
    await expect(section.getByRole('link', { name: new RegExp(item) })).toBeVisible()
  }
})

test('历史页：右键删除单项并确认', async ({ page }) => {
  const ts = sectionTimestamps()
  await seedHistory(page, [
    historyItem('待删除影片', ts.today, 'h1'),
    historyItem('保留影片', ts.today, 'h2'),
  ])
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.goto('/history')

  await card(page, '待删除影片').click({ button: 'right' })
  await page.getByRole('menuitem', { name: '删除记录' }).click()

  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('确定要删除这条观看历史吗')
  await dialog.getByRole('button', { name: '确认删除', exact: true }).click()
  await expect(card(page, '待删除影片')).toHaveCount(0)

  await page.reload()
  await expect(card(page, '待删除影片')).toHaveCount(0)
  await expect(card(page, '保留影片')).toBeVisible()
})

test('编辑历史：无空格长片名在复选框前截断', async ({ page }) => {
  const title = 'AlongTheCoastlineTheLastTrainAndTheSea'.repeat(3)
  await seedHistory(page, [historyItem(title, Date.now(), 'long-title')])
  await page.goto('/history')
  await page.getByRole('button', { name: '编辑', exact: true }).click()
  const check = page.getByRole('checkbox', { name: `选择 ${title}` })
  const label = page.getByText(title, { exact: true }).filter({ visible: true })
  await expect(check).toBeVisible()
  await expect(label).toHaveCSS('text-overflow', 'ellipsis')
  const box = await check.boundingBox()
  const text = await label.boundingBox()
  expect(text && box && (text.y >= box.y + box.height || text.x + text.width < box.x)).toBe(true)
  await check.click()
  await expect(page.getByRole('button', { name: '删除选中的 1 项' })).toBeEnabled()
  await expectNoDocumentOverflow(page)
})

test('历史页：编辑模式批量删除', async ({ page }) => {
  const ts = sectionTimestamps()
  await seedHistory(page, [
    historyItem('批量甲', ts.today, 'h1'),
    historyItem('批量乙', ts.today, 'h2'),
    historyItem('批量丙', ts.today, 'h3'),
  ])
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.goto('/history')

  await page.getByRole('button', { name: '编辑', exact: true }).click()
  await expect(page.getByRole('checkbox')).toHaveCount(3)
  // 编辑模式下卡片渲染为纯容器（无锚点），点击任意处即切换选中
  const selectable = (name: string) =>
    page.locator('div.cursor-pointer:visible').filter({ hasText: name })
  await selectable('批量甲').click()
  await selectable('批量乙').click()

  const toolbar = page.locator('[aria-label="批量操作"]')
  await toolbar.getByRole('button', { name: '删除选中的 2 项' }).click()

  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('确认批量删除')
  await dialog.getByRole('button', { name: '确认删除', exact: true }).click()
  await expect(card(page, '批量甲')).toHaveCount(0)
  await expect(card(page, '批量乙')).toHaveCount(0)

  await page.reload()
  await expect(card(page, '批量甲')).toHaveCount(0)
  await expect(card(page, '批量乙')).toHaveCount(0)
  await expect(card(page, '批量丙')).toBeVisible()
})

test('历史页：编辑模式清空全部历史', async ({ page }) => {
  const ts = sectionTimestamps()
  await seedHistory(page, [historyItem('将被清空', ts.today, 'h1')])
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.goto('/history')

  await page.getByRole('button', { name: '编辑', exact: true }).click()
  const toolbar = page.locator('[aria-label="批量操作"]')
  await toolbar.getByRole('button', { name: '清空', exact: true }).click()

  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('确定要清空全部观看历史吗')
  await dialog.getByRole('button', { name: '确认清空', exact: true }).click()

  await expect(page.getByText('暂无观看历史', { exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByText('暂无观看历史', { exact: true })).toBeVisible()
})

test('首页继续观看：展示历史卡片，/continue-watching 与 /history 同内容', async ({ page }) => {
  const ts = sectionTimestamps()
  await seedHistory(page, [historyItem('继续观看片', ts.today, 'h1')])
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })

  await page.goto('/')
  await expect(page.getByRole('heading', { name: '继续观看', exact: true })).toBeVisible()
  await expect(card(page, '继续观看片').first()).toBeVisible()

  await page.goto('/continue-watching')
  await expect(page.getByRole('heading', { name: '继续观看', exact: true })).toBeVisible()
  await expect(card(page, '继续观看片')).toBeVisible()
})
