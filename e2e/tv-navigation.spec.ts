import { expect, test } from '@playwright/test'
import { cmsVod, expectNoDocumentOverflow, seedLocalStorage } from './helpers'

const title = '遥控测试剧 第一季'
const headers = { 'access-control-allow-origin': '*' }
const viewport = '[data-main-scroll-area] [data-slot="scroll-area-viewport"]'

test.beforeEach(async ({ page }, testInfo) => {
  const name = testInfo.project.name
  await page.setViewportSize({
    width: name === 'mobile' ? 430 : name === 'tablet' ? 820 : 1280,
    height: 720,
  })
  await page.emulateMedia({
    colorScheme: name === 'tablet' ? 'dark' : 'light',
    reducedMotion: 'reduce',
  })
  await seedLocalStorage(page, 'ouonnki-tv-api-store', {
    version: 6,
    state: {
      videoAPIs: ['a', 'b'].map(id => ({
        id,
        name: id === 'a' ? '甲源' : '乙源',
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
        OKI_INITIAL_VIDEO_SOURCES: '',
        OKI_TMDB_API_TOKEN: '',
        OKI_ACCESS_PASSWORD: '',
        OKI_DISABLE_ANALYTICS: 'true',
        OKI_UPDATE_MANIFEST_URL: '',
      })}`,
    }),
  )
  await page.route('**/api.php/provide/vod*', route => {
    const url = new URL(route.request().url())
    const code = url.hostname[0]
    const entry = cmsVod({
      vod_id: url.searchParams.get('ids') || '1',
      vod_name: title,
      type_name: '电视剧',
      vod_play_url: [1, 2, 3]
        .map(n => `第0${n}集$https://media.example/${code}/${n}.m3u8`)
        .join('#'),
    })
    const list =
      url.searchParams.has('ids') || url.searchParams.has('wd')
        ? [entry]
        : Array.from({ length: 24 }, (_, i) =>
            cmsVod({ vod_id: String(i + 1), vod_name: `测试影片${i + 1}` }),
          )
    return route.fulfill({ headers, json: { list, page: 1, pagecount: 1, total: list.length } })
  })
  await page.route('https://media.example/**', route =>
    route.fulfill({
      headers,
      contentType: 'application/vnd.apple.mpegurl',
      body: '#EXTM3U\n#EXT-X-ENDLIST',
    }),
  )
})

test('方向键浏览滚动目录，确认进入播放器与选集，返回后恢复原卡片和位置', async ({
  page,
}, testInfo) => {
  await page.goto('/browse?source=a&page=1')
  const cards = page.locator('[data-tv-card]')
  await expect(cards).toHaveCount(24)
  const press = (key: string) => page.keyboard.press(key)
  await press('ArrowDown')
  await expect(cards.first()).toBeFocused()
  await press('ArrowRight')
  await expect(cards.nth(1)).toBeFocused()
  for (let i = 0; i < 3; i++) await press('ArrowDown')
  const active = page.locator('[data-tv-card]:focus')
  const href = await active.getAttribute('href')
  const position = () =>
    page
      .locator(viewport)
      .first()
      .evaluate(el => el.scrollTop)
  await expect.poll(position).toBeGreaterThan(0)
  const originalTop = await position()
  await press('Enter')
  const player = page.locator('[data-tv-player]')
  await expect(player).toBeFocused({ timeout: 15000 })
  await expect(page.locator('[data-tv-player] video')).toHaveCount(1)
  await page.locator('[data-tv-player] video').evaluate(el => {
    const video = el as HTMLVideoElement
    video.play = async () => {
      video.dataset.tvPlayed = 'yes'
    }
  })
  await press('Enter')
  await expect(page.locator('[data-tv-player] video')).toHaveAttribute('data-tv-played', 'yes')
  await press('ArrowDown')
  await expect(page.getByRole('button', { name: '切换到第01集' })).toBeFocused()
  await press('ArrowRight')
  await press('Enter')
  await expect(page.getByRole('button', { name: '切换到第02集' })).toHaveAttribute(
    'aria-current',
    'true',
  )
  await press('Escape')
  await expect(page.locator(`[data-tv-card][href="${href}"]`)).toBeFocused({ timeout: 15000 })
  await expect.poll(position).toBe(originalTop)
  await expectNoDocumentOverflow(page)
  await page.screenshot({
    path: testInfo.outputPath('focus-restored.png'),
    animations: 'disabled',
    scale: 'css',
  })
  await press('ArrowLeft')
  await expect(active).not.toHaveAttribute('href', href!)
  await press('Tab')
  await expect(page.locator('html')).not.toHaveAttribute('data-tv-active')
})

test('遥控器能展开换源面板，切换同集线路并退出', async ({ page }) => {
  // CI 平板冷启动偶尔超过默认 5s locator 等待，但应用随后可正常完成同一流程。
  test.setTimeout(90_000)
  await page.goto('/search?mode=direct&q=' + encodeURIComponent(title))
  await expect(page.getByRole('button', { name: `选择《${title}》的播放源` })).toBeVisible({ timeout: 30_000 })
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-tv-player]')).toBeFocused()
  const first = new URL(page.url()).pathname.split('/')[3]
  const other = first === 'a' ? 'b' : 'a'
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('[data-tv-panel="sources"]')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator(`[data-tv-source="${first}"]`)).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(page.locator(`[data-tv-source="${other}"]`)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(new RegExp('/play/cms/' + other + '/1'))
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-tv-card]')).toBeFocused()
})

test('输入框保留光标操作，鼠标点击和弹层保持原行为', async ({ page }) => {
  await page.goto('/search?mode=direct')
  const input = page.getByPlaceholder('搜索电影、剧集...')
  await input.fill('影片')
  await input.press('ArrowLeft')
  expect(await input.evaluate(node => (node as HTMLInputElement).selectionStart)).toBe(1)
  await expect(input).toBeFocused()
  await page.goto('/')
  const button = page.getByRole('button', { name: '管理首页栏目' })
  await button.click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('html')).not.toHaveAttribute('data-tv-active')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(page).toHaveURL(/\/$/)
})
