import { expect, test, type Page } from '@playwright/test'
import { cmsVod, expectNoDocumentOverflow, seedLocalStorage } from './helpers'

const names = ['甲源', '乙源', '丙源', '丁源']
const headers = { 'access-control-allow-origin': '*' }

async function prepareSearch(page: Page, count = 4) {
  const config = {
    OKI_TMDB_API_TOKEN: '',
    OKI_INITIAL_VIDEO_SOURCES: '',
    OKI_INITIAL_CONFIG: JSON.stringify({ settings: { network: { isProxyEnabled: false } } }),
    OKI_UPDATE_MANIFEST_URL: '',
    OKI_DISABLE_ANALYTICS: 'true',
    OKI_ACCESS_PASSWORD: '',
  }
  await page.route('**/runtime-config.js', route =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `globalThis.__OKI_RUNTIME_CONFIG__ = ${JSON.stringify(config)}`,
    }),
  )
  await seedLocalStorage(page, 'ouonnki-tv-api-store', {
    version: 6,
    state: {
      videoAPIs: names.slice(0, count).map((name, index) => ({
        id: `s${index}`,
        name,
        url: `https://s${index}.example/api.php/provide/vod`,
        retry: 0,
        isEnabled: true,
      })),
    },
  })
  await page.goto('/search?mode=direct')
  return page.getByPlaceholder('搜索电影、剧集...')
}

test('直连搜索区分四种结果，重试仅请求对应异常源', async ({ page }, testInfo) => {
  if (testInfo.project.name === 'mobile') await page.setViewportSize({ width: 430, height: 900 })
  await page.emulateMedia({
    colorScheme: testInfo.project.name === 'tablet' ? 'dark' : 'light',
    reducedMotion: 'reduce',
  })
  const requests = [0, 0, 0, 0]
  await page.route('**/api.php/provide/vod*', async route => {
    const url = new URL(route.request().url())
    const index = Number(url.hostname[1])
    requests[index]++
    const status = index === 2 ? 503 : index === 3 && requests[index] === 1 ? 504 : 200
    const list =
      index === 1 ? [] : [cmsVod({ vod_id: String(index + 1), vod_name: names[index] + '影片' })]
    await route.fulfill({
      status,
      headers,
      contentType: 'application/json',
      body: JSON.stringify({ list, page: 1, pagecount: 1, total: list.length }),
    })
  })
  const input = await prepareSearch(page)
  await input.fill('影片')
  await input.press('Enter')
  await expect(page.getByText('甲源影片', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '源状态，已完成 4/4 个源' }).click()
  const panel = page.getByRole('dialog', { name: '视频源搜索状态' })
  await expect(panel.locator('dt')).toHaveText(['命中', '无匹配', '失败', '超时'])
  await expect(panel.locator('dd')).toHaveText(['1', '1', '1', '1'])
  await expect(panel.getByRole('button')).toHaveCount(2)
  await expectNoDocumentOverflow(page)
  await page.screenshot({ path: testInfo.outputPath('source-status.png'), animations: 'disabled' })
  await panel.getByRole('button', { name: '重试丁源' }).click()
  await expect(panel.locator('dd')).toHaveText(['2', '1', '1', '0'])
  await expect(page.getByText('丁源影片', { exact: true })).toBeVisible()
  await expect(page.getByText('甲源影片', { exact: true })).toHaveCount(1)
  expect(requests).toEqual([1, 1, 1, 2])
})

test('切换关键词后忽略上一次查询的迟到响应', async ({ page }) => {
  let release!: () => void
  const blocked = new Promise<void>(resolve => {
    release = resolve
  })
  let received = false
  await page.route('**/api.php/provide/vod*', async route => {
    const keyword = new URL(route.request().url()).searchParams.get('wd')!
    if (keyword === '旧关键词') {
      received = true
      await blocked
    }
    const list = [cmsVod({ vod_id: '123', vod_name: keyword + '影片' })]
    await route.fulfill({
      status: 200,
      headers,
      contentType: 'application/json',
      body: JSON.stringify({ list }),
    })
  })
  const input = await prepareSearch(page, 1)
  await input.fill('旧关键词')
  await input.press('Enter')
  await expect.poll(() => received).toBe(true)
  await input.fill('新关键词')
  await input.press('Enter')
  await expect(page.getByText('新关键词影片', { exact: true })).toBeVisible()
  release()
  await page.getByRole('button', { name: '源状态，已完成 1/1 个源' }).click()
  await expect(page.getByRole('dialog', { name: '视频源搜索状态' }).locator('dd')).toHaveText([
    '1',
    '0',
    '0',
    '0',
  ])
  await expect(page.getByText('旧关键词影片', { exact: true })).toHaveCount(0)
})
