import { expect, test } from '@playwright/test'
import { addVideoSource, cmsVod, disableProxy, mockCmsApi, SOURCE_BASE } from './helpers'

const PLAY_VOD = cmsVod({
  vod_id: 'play-1',
  vod_name: 'E2E 播放影片',
  vod_play_url:
    '第01集$https://e2e.example/epl/01.m3u8#第02集$https://e2e.example/epl/02.m3u8',
})

test('播放器：搜索结果进入播放页，选集与返回可用', async ({ page }) => {
  const m3u8Requests: string[] = []
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await disableProxy(page)
  await mockCmsApi(page, params => {
    if (params.get('wd')) return [PLAY_VOD]
    if (params.get('ids')) return [PLAY_VOD]
    return []
  })
  await page.route('**/epl/*.m3u8', async route => {
    m3u8Requests.push(route.request().url())
    await route.fulfill({
      status: 200,
      contentType: 'application/vnd.apple.mpegurl',
      headers: { 'access-control-allow-origin': '*' },
      body: [
        '#EXTM3U',
        '#EXT-X-VERSION:3',
        '#EXT-X-TARGETDURATION:2',
        '#EXTINF:2.0,',
        'https://e2e.example/epl/seg-0.ts',
        '#EXT-X-ENDLIST',
      ].join('\n'),
    })
  })
  await page.route('**/epl/*.ts', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'video/mp2t',
      headers: { 'access-control-allow-origin': '*' },
      body: Buffer.alloc(1024, 0),
    })
  })

  // 添加源 → 搜索 → 点击结果进入播放页
  await page.goto('/settings/source')
  await addVideoSource(page, 'e2e 播放源', SOURCE_BASE)
  await page.goto('/search?mode=direct')
  const input = page.getByPlaceholder('搜索电影、剧集...')
  await input.fill('播放')
  await input.press('Enter')
  await expect(page.getByText('E2E 播放影片', { exact: true })).toBeVisible()

  await page.getByRole('link', { name: /E2E 播放影片/ }).click()
  await expect(page).toHaveURL(/\/play\/cms\//)

  // CMS 播放页无 hero 返回按钮（hero 仅 TMDB 路由渲染），验证播放器外壳与选集面板
  // CI 2 核 runner 并行挤占下，播放页冷加载（Artplayer + hls.js + 模块图）实测 >5s 才发起详情请求，
  // 默认 5s expect 超时不够，首个断言放宽到 15s；后续断言与本次渲染同一批次，保持默认
  await expect(page.getByText('选集', { exact: true })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText(/共 2 集/)).toBeVisible()
  await expect(page.getByRole('heading', { name: '影视介绍', exact: true })).toBeVisible()
  await expect(page.locator('video').first()).toBeAttached()
  await expect
    .poll(() => m3u8Requests.length)
    .toBeGreaterThanOrEqual(1)
  expect(m3u8Requests[0]).toContain('/epl/01.m3u8')

  // 切换到第 2 集
  await page.getByRole('button', { name: '切换到第02集' }).click()
  await expect
    .poll(() => m3u8Requests.length)
    .toBeGreaterThanOrEqual(2)
  expect(m3u8Requests.at(-1)!).toContain('/epl/02.m3u8')

  // 浏览器返回上一页
  await page.goBack()
  await expect(page).toHaveURL(/\/search/)
})
