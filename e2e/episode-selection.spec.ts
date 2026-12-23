import { expect, test, type Page } from '@playwright/test'
import { cmsVod, expectNoDocumentOverflow, seedLocalStorage } from './helpers'

const SERIES = '测试剧集'
const START_PATH = '/play/tv/505?source=a&id=101&ep=2&season=1'
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }

function playlist(source: string, episodes: number[]) {
  return episodes
    .map(n => `第${String(n).padStart(2, '0')}集$https://media.example/${source}/${n}.m3u8`)
    .join('#')
}

async function mockPlayer(page: Page, alternative?: { episodes: number[]; season?: number; autoSwitch?: boolean }) {
  const tmdb = Boolean(alternative)
  const runtime = {
    OKI_TMDB_API_TOKEN: tmdb ? 'e2e-token' : '',
    OKI_TMDB_API_BASE_URL: 'https://tmdb.example/3',
    OKI_INITIAL_VIDEO_SOURCES: '',
    OKI_INITIAL_CONFIG: JSON.stringify({ settings: {
      network: { isProxyEnabled: false },
      playback: { isAutoSourceSwitchEnabled: alternative?.autoSwitch ?? false },
    } }),
    OKI_UPDATE_MANIFEST_URL: '',
    OKI_DISABLE_ANALYTICS: 'true',
  }
  await page.route('**/runtime-config.js', route =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `globalThis.__OKI_RUNTIME_CONFIG__ = ${JSON.stringify(runtime)}`,
    }),
  )
  await seedLocalStorage(page, 'ouonnki-tv-api-store', {
    version: 6,
    state: {
      videoAPIs: (tmdb ? ['a', 'b'] : ['a']).map(id => ({
        id,
        name: id === 'a' ? '甲源' : '乙源',
        isEnabled: true,
        retry: 0,
        url: `https://${id}.example/api.php/provide/vod`,
      })),
    },
  })
  await page.route('https://tmdb.example/**', route =>
    route.fulfill({
      contentType: 'application/json',
      headers: CORS,
      body: JSON.stringify({
        id: 505,
        name: SERIES,
        first_air_date: '2026-01-01',
        seasons: [{ id: 10, season_number: 1, name: '第一季', episode_count: 3 }],
      }),
    }),
  )
  const original = playlist('a', [1, 2, 3])
  const firstPlaylist = tmdb
    ? original
    : original.replace('https://media.example/a/2.m3u8', 'invalid')
  await page.route('**/api.php/provide/vod*', route => {
    const { hostname, searchParams } = new URL(route.request().url())
    const second = hostname === 'b.example'
    const id = second ? '202' : '101'
    // 搜索结果同名，只有详情能发现换源后的季数或分集差异。
    const detail = searchParams.get('ids') === id
    const season = second ? (alternative?.season ?? 1) : 1
    const item = cmsVod({
      vod_id: id,
      vod_name: detail ? `${SERIES} 第${season}季` : SERIES,
      type_name: '电视剧',
      vod_play_url: second && alternative ? playlist('b', alternative.episodes) : firstPlaylist,
    })
    const list = detail || searchParams.has('wd') ? [item] : []
    return route.fulfill({
      contentType: 'application/json',
      headers: CORS,
      body: JSON.stringify({ list, page: 1, pagecount: 1, total: list.length }),
    })
  })
  const requests: string[] = []
  await page.route('https://media.example/**/*.m3u8', route => {
    requests.push(new URL(route.request().url()).pathname)
    return route.fulfill({
      contentType: 'application/vnd.apple.mpegurl',
      headers: CORS,
      body: '#EXTM3U\n#EXT-X-TARGETDURATION:2\n#EXT-X-ENDLIST',
    })
  })
  return requests
}

test('CMS 选集：中间地址失效，切换显示顺序后第 3 集仍请求原地址', async ({ page }) => {
  const requests = await mockPlayer(page)
  await page.goto('/play/cms/a/101')
  await expect(page.getByText('共 2 集', { exact: true })).toBeVisible({ timeout: 15_000 })
  await expect.poll(() => requests.at(-1)).toBe('/a/1.m3u8')
  await expect(page.getByRole('button', { name: '切换到第02集' })).toHaveCount(0)
  await page.getByRole('button', { name: '倒序' }).click()
  const third = page.getByRole('button', { name: '切换到第03集' })
  await third.click()
  await expect(third).toHaveAttribute('aria-current', 'true')
  await expect.poll(() => requests.at(-1)).toBe('/a/3.m3u8')
  await expectNoDocumentOverflow(page)
})

test('CMS 续看：列表缩短后按原集名取回第 3 集，目标集缺失时不误播', async ({ page }) => {
  const requests = await mockPlayer(page)
  await page.goto('/play/cms/a/101?ep=2&episodeName=' + encodeURIComponent('第03集'))
  await expect.poll(() => requests.at(-1), { timeout: 15000 }).toBe('/a/3.m3u8')
  await page.goto('/play/cms/a/101?ep=1&episodeName=' + encodeURIComponent('第02集'))
  const dialog = page.getByRole('dialog', { name: '请重新选择剧集' })
  await expect(dialog).toBeVisible()
  expect(requests.every(path => path === '/a/3.m3u8')).toBe(true)
  await dialog.getByRole('button', { name: '第01集' }).click()
  await expect.poll(() => requests.at(-1)).toBe('/a/1.m3u8')
})

async function openSources(page: Page, requests: string[]) {
  await page.goto(START_PATH)
  await expect(page.getByRole('button', { name: '切换到第03集' })).toHaveAttribute(
    'aria-current',
    'true',
    { timeout: 15_000 },
  )
  await expect.poll(() => requests.at(-1)).toBe('/a/3.m3u8')
  await page.getByRole('button', { name: '展开或收起换源面板' }).click()
  return page.getByRole('button', { name: '切换到视频源 乙源' })
}

for (const scenario of [
  { name: '倒序', episodes: [3, 2, 1], select: 3 },
  { name: '缺集', episodes: [1, 2], select: 2 },
  { name: '跨季', episodes: [1, 2, 3], season: 2, select: 1 },
]) {
  test(`TMDB 换源：${scenario.name}时先重新选集，取消保留原集，确认后仅请求所选集`, async ({
    page,
  }) => {
    const requests = await mockPlayer(page, scenario)
    const switchSource = await openSources(page, requests)
    const dialog = page.getByRole('dialog', { name: '请重新选择剧集' })
    await switchSource.click()
    await expect(dialog).toBeVisible()
    await expect(page).toHaveURL(START_PATH)
    await expectNoDocumentOverflow(page)
    await dialog.getByRole('button', { name: '取消' }).click()
    await expect(dialog).toBeHidden()
    await expect(page).toHaveURL(START_PATH)
    await switchSource.click()
    await expect(dialog).toBeVisible()
    expect(requests.every(path => path === '/a/3.m3u8')).toBe(true)
    await dialog.getByRole('button', { name: `第0${scenario.select}集`, exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect(page).toHaveURL(/[?&]source=b&/)
    if (scenario.season) await expect(page).toHaveURL(/[?&]season=2(?:&|$)/)
    const target = `/b/${scenario.select}.m3u8`
    await expect.poll(() => requests.at(-1)).toBe(target)
    expect(requests.every(path => path === '/a/3.m3u8' || path === target)).toBe(true)
  })
}

test('TMDB 换源：同季同序可直接续看同一集', async ({ page }) => {
  const requests = await mockPlayer(page, { episodes: [1, 2, 3] })
  const switchSource = await openSources(page, requests)
  await switchSource.click()
  await expect.poll(() => requests.at(-1)).toBe('/b/3.m3u8')
  await expect(page).toHaveURL(/[?&]source=b&/)
  await expect(page.getByRole('dialog', { name: '请重新选择剧集' })).toBeHidden()
})

for (const automatic of [false, true]) {
  test(`断流优先重试本源，${automatic ? '自动' : '手动'}换源仅一次且可撤回`, async ({ page }) => {
    await mockPlayer(page, { episodes: [1, 2, 3], autoSwitch: automatic })
    const requests: string[] = []
    // 保持清单请求等待，按指定次序模拟已播放、重试失败和备用源故障。
    await page.route('https://media.example/**/*.m3u8', route => {
      requests.push(new URL(route.request().url()).pathname)
    })
    await page.goto(START_PATH)
    const interrupt = () => page.locator('video').first().evaluate(video => {
      Object.defineProperty(video, 'currentTime', { configurable: true, value: 42, writable: true })
      video.dispatchEvent(new Event('hls-fatal-error'))
    })
    await expect.poll(() => requests, { timeout: 15000 }).toEqual(['/a/3.m3u8'])
    await interrupt()
    await expect.poll(() => requests).toEqual(['/a/3.m3u8', '/a/3.m3u8'])
    await interrupt()
    if (!automatic) {
      const switchButton = page.getByRole('button', { name: '换源续播' })
      await expect(switchButton).toBeVisible()
      expect(requests).toHaveLength(2)
      await switchButton.click()
    }
    await expect.poll(() => requests.at(-1)).toBe('/b/3.m3u8')
    await interrupt()
    await expect(page.getByText('当前线路加载失败')).toBeVisible()
    const overlay = page.locator('[data-recovery="true"]')
    await expect(overlay.getByRole('button', { name: '重试当前线路' })).toBeInViewport()
    await expect(overlay.locator('.art-loading')).toBeHidden()
    expect(requests).toHaveLength(3)
    await expectNoDocumentOverflow(page)
    await page.getByRole('button', { name: '撤回换源' }).click()
    await expect.poll(() => requests.at(-1)).toBe('/a/3.m3u8')
    await expect(page).toHaveURL(START_PATH)
    await expect(page.getByRole('button', { name: '撤回换源' })).toHaveCount(0)
  })
}
