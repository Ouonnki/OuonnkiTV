import { expect, test } from '@playwright/test'
import { cmsVod, expectNoDocumentOverflow, seedLocalStorage } from './helpers'

test('首个源立即可播放，同片聚合支持筛选、平铺与指定来源播放', async ({ page }, testInfo) => {
  if (testInfo.project.name === 'mobile') await page.setViewportSize({ width: 430, height: 900 })
  await page.emulateMedia({
    colorScheme: testInfo.project.name === 'tablet' ? 'dark' : 'light',
    reducedMotion: 'reduce',
  })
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
      videoAPIs: ['a', 'b'].map(id => ({
        id,
        name: id === 'a' ? '甲源' : '乙源',
        url: `https://${id}.example/api.php/provide/vod`,
        retry: 0,
        timeout: 15000,
        isEnabled: true,
      })),
    },
  })
  let release!: () => void
  const gate = new Promise<void>(resolve => {
    release = resolve
  })
  const title = '时光旅行'
  const headers = { 'access-control-allow-origin': '*' }
  await page.route('**/api.php/provide/vod*', async route => {
    const url = new URL(route.request().url())
    const isA = url.hostname === 'a.example'
    if (!isA) await gate
    const item = cmsVod({
      vod_id: isA ? '101' : '202',
      vod_name: title,
      vod_play_url: '正片$https://media.example/movie.m3u8',
    })
    const remake = cmsVod({ vod_id: '203', vod_name: title, vod_year: '2003' })
    const list = isA || url.searchParams.has('ids') ? [item] : [item, remake]
    await route.fulfill({ headers, json: { list, page: 1, pagecount: 1, total: list.length } })
  })
  await page.route('https://media.example/**', route =>
    route.fulfill({
      headers,
      contentType: 'application/vnd.apple.mpegurl',
      body: '#EXTM3U\n#EXT-X-TARGETDURATION:2\n#EXT-X-ENDLIST',
    }),
  )
  await page.goto('/search?mode=direct&q=' + encodeURIComponent(title))
  const posters = page.locator('a[href^="/play/cms/"] p')
  const original = page.locator('a[href="/play/cms/a/101"]')
  const pick = page.getByRole('button', { name: `选择《${title}》的播放源` })
  await expect(original).toBeVisible({ timeout: 15000 })
  await expect(posters).toHaveCount(1)
  release()
  await expect(pick).toBeVisible()
  await expect(posters).toHaveCount(2)
  await expect(original).toBeVisible()

  await page.getByRole('button', { name: '平铺', exact: true }).click()
  await expect(pick).toHaveCount(0)
  await expect(posters).toHaveCount(3)
  await page.getByRole('combobox', { name: '按年份筛选' }).click()
  await page.getByRole('option', { name: '2003' }).click()
  await expect(posters).toHaveCount(1)
  await expect(page.locator('a[href="/play/cms/b/203"]')).toBeVisible()
  await page.getByRole('combobox', { name: '按来源筛选' }).click()
  await page.getByRole('option', { name: '甲源' }).click()
  await expect(posters).toHaveCount(0)
  await page.getByRole('button', { name: '清空筛选' }).click()
  await expect(posters).toHaveCount(3)
  await page.getByRole('button', { name: '聚合', exact: true }).click()
  await page.getByRole('combobox', { name: '按来源筛选' }).click()
  await page.getByRole('option', { name: '甲源' }).click()
  await expect(posters).toHaveCount(1)
  await expect(original).toBeVisible()
  await pick.click()
  const menu = page.getByRole('dialog', { name: '选择播放源' })
  await expect(menu.getByRole('link')).toHaveCount(2)
  await expectNoDocumentOverflow(page)
  await page.screenshot({ path: testInfo.outputPath('aggregation.png'), animations: 'disabled', scale: 'css' })
  await menu.getByRole('link', { name: '乙源' }).click()
  await expect(page).toHaveURL(/\/play\/cms\/b\/202$/)
  await expect(page.getByRole('button', { name: '展开或收起换源面板' })).toBeVisible()
})
