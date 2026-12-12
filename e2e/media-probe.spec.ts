import { expect, test } from '@playwright/test'
import { cmsVod, expectNoDocumentOverflow, seedLocalStorage } from './helpers'

const headers = { 'access-control-allow-origin': '*' }
const names = { a: '甲源', b: '乙源', c: '丙源' }
const title = '线路测试剧 第一季'

test.beforeEach(async ({ page }, testInfo) => {
  if (testInfo.project.name === 'mobile') await page.setViewportSize({ width: 430, height: 900 })
  await page.emulateMedia({
    colorScheme: testInfo.project.name === 'tablet' ? 'dark' : 'light',
    reducedMotion: 'reduce',
  })
  await seedLocalStorage(page, 'ouonnki-tv-api-store', {
    version: 6,
    state: {
      videoAPIs: Object.entries(names).map(([id, name]) => ({
        id,
        name,
        url: `https://${id}.example/api.php/provide/vod`,
        retry: 0,
        isEnabled: true,
      })),
    },
  })
  await page.route('**/runtime-config.js', route =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `globalThis.__OKI_RUNTIME_CONFIG__ = ${JSON.stringify({
        OKI_INITIAL_CONFIG: JSON.stringify({ settings: { network: { isProxyEnabled: false } } }),
        OKI_TMDB_API_TOKEN: '',
        OKI_INITIAL_VIDEO_SOURCES: '',
        OKI_ACCESS_PASSWORD: '',
        OKI_DISABLE_ANALYTICS: 'true',
        OKI_UPDATE_MANIFEST_URL: '',
      })}`,
    }),
  )
})

test('播放器只探测目标集，跳过缺集候选，保留原线路和选集', async ({ page }, testInfo) => {
  const media: string[] = []
  await page.route('**/api.php/provide/vod*', route => {
    const id = new URL(route.request().url()).hostname[0]
    const episodes = id === 'b' ? [1, 3] : [1, 2, 3]
    const list = [
      cmsVod({
        vod_id: '123',
        vod_name: title,
        type_name: '电视剧',
        vod_play_url: episodes
          .map(n => `第0${n}集$https://media.example/${id}/${n}/master.m3u8`)
          .join('#'),
      }),
    ]
    return route.fulfill({ headers, json: { list, page: 1, pagecount: 1, total: 1 } })
  })
  await page.route('https://media.example/**', route => {
    const path = new URL(route.request().url()).pathname
    media.push(path)
    if (path.endsWith('.ts')) {
      return route.fulfill({ headers, contentType: 'video/mp2t', body: 'sample' })
    }
    return route.fulfill({
      headers,
      contentType: 'application/vnd.apple.mpegurl',
      body: path.endsWith('master.m3u8')
        ? '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=50000\nlist.m3u8'
        : '#EXTM3U\n#EXT-X-TARGETDURATION:3\n#EXTINF:3,\nfirst.ts\n#EXT-X-ENDLIST',
    })
  })
  await page.goto('/search?mode=direct&q=' + encodeURIComponent(title))
  await page
    .getByRole('button', { name: `选择《${title}》的播放源` })
    .filter({ hasText: '3 个源' })
    .click()
  await page.getByRole('dialog', { name: '选择播放源' }).getByRole('link', { name: /甲源/ }).click()
  const second = page.getByRole('button', { name: '切换到第02集' })
  await second.click()
  await expect(second).toHaveAttribute('aria-current', 'true')
  expect(media.some(path => /^\/[bc]\//.test(path))).toBe(false)
  await page.getByRole('button', { name: '检测本集线路' }).click()
  const panel = page.getByRole('dialog', { name: '本集线路检测' })
  const missing = panel.getByRole('listitem').filter({ hasText: '乙源' })
  const valid = panel.getByRole('listitem').filter({ hasText: '丙源' })
  await expect(missing).toContainText('未确认同集')
  await expect(valid).toContainText('同集匹配')
  await expect(valid).toContainText(/清单和首段可读取\d+ ms/)
  expect(media.filter(path => /^\/[bc]\//.test(path))).toEqual([
    '/c/2/master.m3u8',
    '/c/2/list.m3u8',
    '/c/2/first.ts',
  ])
  await expectNoDocumentOverflow(page)
  await page.screenshot({
    path: testInfo.outputPath('episode-probe.png'),
    animations: 'disabled',
    scale: 'css',
  })
  await page.keyboard.press('Escape')
  await expect(second).toHaveAttribute('aria-current', 'true')
  await expect(page).toHaveURL(/\/play\/cms\/a\/123\?ep=1/)
})

test('设置页依次定位并重试搜索、详情和媒体故障', async ({ page }, testInfo) => {
  const calls = { search: 0, detail: 0, media: 0 }
  await page.route('**/api.php/provide/vod*', route => {
    const url = new URL(route.request().url())
    if (url.hostname !== 'b.example') return route.abort()
    const stage = url.searchParams.has('ids') ? 'detail' : 'search'
    calls[stage]++
    const list = [
      cmsVod({
        vod_id: '111',
        vod_name: title,
        vod_play_url: '第01集$https://media.example/movie.mp4',
      }),
    ]
    return route.fulfill({ status: calls[stage] === 1 ? 503 : 200, headers, json: { list } })
  })
  await page.route('https://media.example/movie.mp4', route => {
    calls.media++
    return route.fulfill({
      status: calls.media === 1 ? 502 : 206,
      headers,
      contentType: 'video/mp4',
      body: 'video',
    })
  })
  await page.goto('/settings/source')
  await page.getByRole('button', { name: '诊断', exact: true }).click()
  const panel = page.getByRole('dialog', { name: '视频源诊断' })
  await panel.getByRole('combobox', { name: '诊断视频源' }).click()
  await page.getByRole('option', { name: '乙源' }).click()
  await panel.getByLabel('诊断关键词').fill('测试剧')
  await panel.getByRole('button', { name: '开始诊断' }).click()
  await panel.getByRole('button', { name: '重试搜索' }).click()
  await panel.getByRole('button', { name: '重试详情' }).click()
  await expect(panel).toContainText('视频文件请求失败')
  await panel.getByRole('button', { name: '重试媒体' }).click()
  await expect(panel).toContainText('MP4 文件可读取')
  expect(calls).toEqual({ search: 2, detail: 2, media: 2 })
  await expectNoDocumentOverflow(page)
  await page.screenshot({
    path: testInfo.outputPath('source-probe.png'),
    animations: 'disabled',
    scale: 'css',
  })
})
