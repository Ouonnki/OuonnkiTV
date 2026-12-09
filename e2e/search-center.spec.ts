import { expect, test } from '@playwright/test'
import { addVideoSource, cmsVod, disableProxy, mockCmsApi, prepareDirectSearch, SOURCE_BASE } from './helpers'

test('直连搜索：结果渲染、请求参数与 URL 同步', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  const requests = await mockCmsApi(page, params => {
    if (params.get('wd')) return [cmsVod({ vod_id: 'e2e-1', vod_name: 'E2E 搜索影片' })]
    return []
  })
  const input = await prepareDirectSearch(page)

  await input.fill('测试片')
  await input.press('Enter')

  await expect.poll(() => requests.length).toBeGreaterThanOrEqual(1)
  const requestUrl = new URL(requests.at(-1)!)
  expect(requestUrl.searchParams.get('wd')).toBe('测试片')
  await expect(page).toHaveURL(/\/search\?.*q=/)
  await expect(page.getByText('E2E 搜索影片', { exact: true })).toBeVisible()
})

test('直连搜索：搜索历史记录、复用、单删与清空', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await mockCmsApi(page, () => [])
  const input = await prepareDirectSearch(page)
  const clearInput = input.locator('xpath=following-sibling::button[1]')

  await input.fill('历史词条甲')
  await input.press('Enter')
  await expect(page).toHaveURL(/q=/)

  // 清空搜索词回到 hub，兼容模式下展示最近搜索
  await clearInput.click()
  await expect(page).toHaveURL(/\/search(\?.*)?$/)
  await expect(page.getByText('最近搜索', { exact: true })).toBeVisible()

  // 点击历史词条复用搜索
  const chip = page.getByRole('button', { name: '历史词条甲', exact: true }).first()
  await expect(chip).toBeVisible()
  await chip.click()
  await expect(page).toHaveURL(/q=/)

  // 单条删除历史
  await clearInput.click()
  await page.getByRole('button', { name: '删除搜索历史：历史词条甲' }).click()
  await expect(page.getByRole('button', { name: '历史词条甲', exact: true })).toHaveCount(0)

  // 再次搜索后清空全部历史
  await input.fill('历史词条乙')
  await input.press('Enter')
  await expect(page).toHaveURL(/q=/)
  await clearInput.click()
  await page.getByRole('button', { name: '清除', exact: true }).click()
  await expect(page.getByText('历史词条乙')).toHaveCount(0)
})

test('直连搜索：空结果展示空态', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await mockCmsApi(page, () => [])
  const input = await prepareDirectSearch(page)

  await input.fill('不存在的词')
  await input.press('Enter')

  await expect(page.getByText('换个关键词试试吧', { exact: true })).toBeVisible()
})

test('首页源推荐列表：无数据显示空态、有数据渲染卡片', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await mockCmsApi(page, params =>
    params.get('wd') || params.get('ids')
      ? []
      : [cmsVod({ vod_id: 'e2e-list-1', vod_name: 'E2E 推荐影片' })],
  )
  await disableProxy(page)

  await page.goto('/')
  await expect(page.getByText('暂无视频源', { exact: true })).toBeVisible()

  await page.goto('/settings/source')
  await addVideoSource(page, 'e2e 推荐源', SOURCE_BASE)

  await page.goto('/')
  await expect(page.getByText('e2e 推荐源', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('E2E 推荐影片', { exact: true }).first()).toBeVisible()
})
