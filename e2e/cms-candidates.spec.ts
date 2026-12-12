import { expect, test } from '@playwright/test'
import { cmsVod, expectNoDocumentOverflow, seedLocalStorage } from './helpers'

test('同片聚合进入播放器，选集、换源、再选集时仍保留候选，单源链接可独立打开', async ({ page }) => {
  const title = '聚合测试剧 第一季'
  const sources = ['a', 'b'].map(id => ({
    id, name: id === 'a' ? '甲源' : '乙源', url: `https://${id}.example/api.php/provide/vod`,
    isEnabled: true, retry: 0,
  }))
  await seedLocalStorage(page, 'ouonnki-tv-api-store', { version: 6, state: { videoAPIs: sources } })
  await page.route('**/runtime-config.js', route => route.fulfill({
    contentType: 'application/javascript',
    body: `globalThis.__OKI_RUNTIME_CONFIG__ = ${JSON.stringify({
      OKI_INITIAL_CONFIG: JSON.stringify({ settings: { network: { isProxyEnabled: false } } }),
      OKI_TMDB_API_TOKEN: '', OKI_INITIAL_VIDEO_SOURCES: '', OKI_ACCESS_PASSWORD: '',
      OKI_DISABLE_ANALYTICS: 'true', OKI_UPDATE_MANIFEST_URL: '',
    })}`,
  }))
  const headers = { 'access-control-allow-origin': '*' }
  const requested: string[] = []
  await page.route('**/api.php/provide/vod*', route => {
    const url = new URL(route.request().url())
    const id = url.hostname[0]
    const vodId = id === 'a' ? '101' : '202'
    const item = cmsVod({
      vod_id: vodId, vod_name: title, type_name: '电视剧',
      vod_play_url: [1, 2].map(n => `第0${n}集$https://media.example/${id}/${n}.m3u8`).join('#'),
    })
    const list = url.searchParams.has('wd') || url.searchParams.get('ids') === vodId ? [item] : []
    return route.fulfill({ headers, json: { list, page: 1, pagecount: 1, total: list.length } })
  })
  await page.route('https://media.example/**', route => {
    requested.push(new URL(route.request().url()).pathname)
    return route.fulfill({
      contentType: 'application/vnd.apple.mpegurl', headers,
      body: '#EXTM3U\n#EXT-X-TARGETDURATION:2\n#EXT-X-ENDLIST',
    })
  })
  await page.goto('/search?mode=direct&q=' + encodeURIComponent(title))
  await expect(page.getByRole('button', { name: `选择《${title}》的播放源` })).toBeVisible({ timeout: 15000 })
  await page.locator('a[href^="/play/cms/"]').first().click()
  await expect.poll(() => requested.length, { timeout: 15000 }).toBeGreaterThan(0)
  const first = requested[0].split('/')[1]
  const target = first === 'a' ? 'b' : 'a'
  const switchPanel = page.getByRole('button', { name: '展开或收起换源面板' })
  await page.getByRole('button', { name: '切换到第02集' }).click()
  await expect.poll(() => requested.at(-1)).toBe(`/${first}/2.m3u8`)
  await switchPanel.click()
  await page.getByRole('button', { name: `切换到视频源 ${target === 'b' ? '乙源' : '甲源'}` }).click()
  await expect.poll(() => requested.at(-1)).toBe(`/${target}/2.m3u8`)
  expect(requested).not.toContain(`/${target}/1.m3u8`)
  await page.getByRole('button', { name: '展开或收起选集面板' }).click()
  await page.getByRole('button', { name: '切换到第01集' }).click()
  await expect.poll(() => requested.at(-1)).toBe(`/${target}/1.m3u8`)
  await expect(switchPanel).toBeVisible()
  await expectNoDocumentOverflow(page)
  await page.goto('/play/cms/a/101?ep=1')
  await expect(page.getByRole('button', { name: '切换到第02集' })).toHaveAttribute('aria-current', 'true')
  await expect(switchPanel).toHaveCount(0)
})
