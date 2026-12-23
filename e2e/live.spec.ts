import { expect, test, type Page } from '@playwright/test'
import { expectNoDocumentOverflow } from './helpers'

const playlist = `#EXTM3U
#EXTINF:-1 tvg-id="one" group-title="资讯",第一台
https://video.example/one.webm
#EXTINF:-1 tvg-id="two" group-title="体育",第二台
https://video.example/two.webm
#EXTINF:-1 group-title="资讯",测试异常
https://video.example/error.m3u8`

const guide = `<?xml version="1.0"?><tv>
<programme channel="two" start="20200101000000 +0000" stop="20500101000000 +0000"><title>运动时间</title></programme>
<programme channel="two" start="20500101000000 +0000" stop="20500101010000 +0000"><title>赛事回顾</title></programme>
</tv>`

test.beforeEach(async ({ page }, testInfo) => {
  if (testInfo.project.name === 'mobile') await page.setViewportSize({ width: 430, height: 900 })
  await page.emulateMedia({
    colorScheme: testInfo.project.name === 'tablet' ? 'dark' : 'light',
    reducedMotion: 'reduce',
  })
  await page.route('**/runtime-config.js', route =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `globalThis.__OKI_RUNTIME_CONFIG__ = ${JSON.stringify({
        OKI_INITIAL_CONFIG: JSON.stringify({ settings: { network: { isProxyEnabled: false } } }),
        OKI_INITIAL_VIDEO_SOURCES: '',
        OKI_ACCESS_PASSWORD: '',
        OKI_TMDB_API_TOKEN: '',
        OKI_DISABLE_ANALYTICS: 'true',
        OKI_UPDATE_MANIFEST_URL: '',
      })}`,
    }),
  )
})

async function enable(page: Page) {
  await page.goto('/settings/system')
  const toggle = page.getByRole('switch', { name: '启用直播' })
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await toggle.click()
  await page.getByRole('link', { name: '管理频道' }).click()
  await expect(page.getByText('还没有频道', { exact: true })).toBeVisible()
}

// 运行时生成极短的纯色 WebM，仅用于验证原生 video 的播放、切台与释放。
async function videoSample(page: Page) {
  const bytes = await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 160
    canvas.height = 90
    const context = canvas.getContext('2d')!
    const stream = canvas.captureStream(10)
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' })
    const chunk = new Promise<Blob>(resolve => {
      recorder.ondataavailable = event => resolve(event.data)
    })
    recorder.start()
    // 至少写入两帧，避免无显示环境只生成 WebM 头。
    for (let index = 0; index < 6; index++) {
      context.fillStyle = index % 2 ? '#23405b' : '#24415c'
      context.fillRect(0, 0, 160, 90)
      await new Promise(resolve => setTimeout(resolve, 120))
    }
    recorder.stop()
    const blob = await chunk
    stream.getTracks().forEach(track => track.stop())
    return Array.from(new Uint8Array(await blob.arrayBuffer()))
  })
  return Buffer.from(bytes)
}

test('直播默认关闭，导入频道与节目单，分组、切台、独立收藏与最近观看', async ({
  page,
}, testInfo) => {
  test.setTimeout(60000)
  await enable(page)
  const clip = await videoSample(page)
  expect(clip.byteLength).toBeGreaterThan(160)
  await page.route('https://video.example/*.webm', route =>
    route.fulfill({ contentType: 'video/webm', body: clip }),
  )
  await page.getByRole('button', { name: '导入频道' }).click()
  await page.getByLabel('M3U 文本').fill(playlist)
  await page.getByRole('button', { name: '预览导入' }).click()
  await expect(page.getByRole('dialog')).toContainText('3 个频道，2 个分组')
  await page.getByRole('button', { name: '确认导入' }).click()
  await page.getByRole('button', { name: '导入节目单' }).click()
  await page.getByRole('button', { name: '文件', exact: true }).click()
  await page
    .getByLabel('XMLTV 文件')
    .setInputFiles({ name: 'guide.xml', mimeType: 'application/xml', buffer: Buffer.from(guide) })
  await page.getByRole('button', { name: '预览导入' }).click()
  await expect(page.getByRole('dialog')).toContainText('匹配 1 个频道')
  await page.getByRole('button', { name: '确认导入' }).click()
  await page.getByRole('button', { name: '收藏', exact: true }).click()
  await expect(page.getByText('还没有收藏频道')).toBeVisible()
  await page.getByRole('button', { name: '查看全部频道' }).click()
  await page.getByRole('textbox', { name: '搜索频道' }).fill('不存在的频道')
  await expect(page.getByText('没有符合条件的频道')).toBeVisible()
  await page.getByRole('button', { name: '清空筛选' }).click()
  const one = page.getByRole('button', { name: /第一台/ })
  const two = page.getByRole('button', { name: /第二台/ })
  await one.click()
  const recent = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('ouonnki-tv-live-library')!).recent.length)
  await expect.poll(recent).toBe(1)
  const previous = await page.locator('video').elementHandle()
  await page.getByRole('combobox', { name: '频道分组' }).click()
  await page.getByRole('option', { name: '体育' }).click()
  await expect(one).toHaveCount(0)
  await two.click()
  await expect.poll(recent).toBe(2)
  await expect(page.locator('video')).toHaveCount(1)
  expect(
    await previous!.evaluate(
      video => !video.hasAttribute('src') && (video as HTMLVideoElement).paused,
    ),
  ).toBe(true)
  await expect(page.getByText('正在播出 · 运动时间')).toBeVisible()
  await expect(page.getByText('赛事回顾')).toBeVisible()
  await page.getByRole('button', { name: '收藏频道' }).click()
  await expect(page.getByRole('button', { name: '取消收藏' })).toBeVisible()
  await expectNoDocumentOverflow(page)
  await page.screenshot({
    path: testInfo.outputPath('live.png'),
    animations: 'disabled',
    scale: 'css',
  })
  await page.reload()
  await page.getByRole('button', { name: '收藏', exact: true }).click()
  await expect(two).toBeVisible()
  await expect(one).toHaveCount(0)
  await page.getByRole('button', { name: '最近观看', exact: true }).click()
  await expect(
    page.getByRole('list', { name: '频道列表' }).getByRole('button').first(),
  ).toContainText('第二台')
  const history = await page.evaluate(
    () =>
      JSON.parse(localStorage.getItem('ouonnki-tv-viewing-history') || '{}').state
        ?.viewingHistory ?? [],
  )
  expect(history).toEqual([])
})

test('直播 URL 预览、取消、失败重试和禁用', async ({ page }) => {
  await enable(page)
  let attempts = 0
  await page.route('https://video.example/playlist.m3u', route =>
    route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      contentType: 'text/plain',
      body: playlist,
    }),
  )
  await page.route('https://video.example/error.m3u8', route => {
    attempts++
    return route.fulfill({
      status: 404,
      headers: { 'access-control-allow-origin': '*' },
      body: 'missing',
    })
  })
  const preview = async () => {
    await page.getByRole('button', { name: '导入频道' }).click()
    await page.getByRole('button', { name: '网址', exact: true }).click()
    await page.getByLabel('M3U 网址').fill('https://video.example/playlist.m3u')
    await page.getByRole('button', { name: '预览导入' }).click()
    await expect(page.getByRole('button', { name: '确认导入' })).toBeVisible()
  }
  await preview()
  await page.getByRole('button', { name: '取消', exact: true }).click()
  await expect(page.getByText('还没有频道', { exact: true })).toBeVisible()
  await preview()
  await page.getByRole('button', { name: '确认导入' }).click()
  await page.getByRole('button', { name: /测试异常/ }).click()
  const retry = page.getByRole('button', { name: '重试直播' })
  await expect(retry).toBeVisible({ timeout: 10000 })
  const before = attempts
  await retry.click()
  await expect.poll(() => attempts).toBeGreaterThan(before)
  await page.getByRole('button', { name: '停止', exact: true }).click()
  await expect(page.locator('video')).toHaveCount(0)
  await page.goto('/settings/system')
  await page.getByRole('switch', { name: '启用直播' }).click()
  await page.goto('/live')
  await expect(page.getByText('直播尚未启用')).toBeVisible()
  await expect(page.getByRole('button', { name: '导入频道' })).toHaveCount(0)
})

test('成员不可通过直接访问或旧开关导入直播源', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('ouonnki-tv-active-account', 'm_live')
    localStorage.setItem('ouonnki-tv-live-enabled', 'true')
    localStorage.setItem('oki:m_live:ouonnki-tv-live-enabled', 'true')
  })
  await page.route('**/api/storage-status', route =>
    route.fulfill({ json: { configured: true, available: true } }),
  )
  await page.route('**/api/auth/session', route =>
    route.fulfill({
      json: {
        authenticated: true,
        user: {
          id: 'm_live',
          username: 'member',
          role: 'member',
          sourceIds: [],
          blockedKeywords: [],
        },
      },
    }),
  )
  await page.route('**/api/sync', route => route.fulfill({ json: { empty: true, revision: 1 } }))
  await page.goto('/live')
  await expect(page.getByText('当前账号未开放直播。')).toBeVisible()
  await expect(page.getByRole('button', { name: '导入频道' })).toHaveCount(0)
  await expect(page.locator('a[href="/live"]')).toHaveCount(0)
  await page.goto('/settings/system')
  await expect(page.getByRole('switch', { name: '启用直播' })).toHaveCount(0)
})
