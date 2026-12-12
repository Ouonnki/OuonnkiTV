import { expect, test, type Page } from '@playwright/test'
import { cmsVod, expectNoDocumentOverflow, seedLocalStorage } from './helpers'

const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }

async function configure(page: Page, tmdb: boolean) {
  const config = {
    OKI_TMDB_API_TOKEN: 'test-token',
    OKI_TMDB_API_BASE_URL: 'https://tmdb.example/3',
    OKI_INITIAL_VIDEO_SOURCES: '',
    OKI_INITIAL_CONFIG: JSON.stringify({
      settings: {
        network: { isProxyEnabled: false },
        system: { tmdbEnabled: tmdb },
        playback: { isViewingHistoryVisible: false },
      },
    }),
    OKI_ACCESS_PASSWORD: '',
    OKI_UPDATE_MANIFEST_URL: '',
    OKI_DISABLE_ANALYTICS: 'true',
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
      videoAPIs: [
        {
          id: 'a',
          name: '测试源',
          url: 'https://a.example/api.php/provide/vod',
          retry: 0,
          isEnabled: true,
        },
      ],
    },
  })
  await seedLocalStorage(page, 'ouonnki-tv-viewing-history', {
    version: 3,
    state: {
      viewingHistory: [
        {
          recordType: 'tmdb',
          title: '隐藏历史',
          sourceCode: 'a',
          vodId: '123',
          tmdbMediaType: 'movie',
          tmdbId: 999,
          episodeIndex: 0,
          duration: 100,
          playbackPosition: 20,
          timestamp: Date.now(),
        },
      ],
    },
  })
  await page.route('**/api.php/provide/vod*', route => {
    const category = new URL(route.request().url()).searchParams.get('t')
    const item = cmsVod({ vod_id: '123', vod_name: category === '7' ? '固定分类影片' : '普通影片' })
    return route.fulfill({
      headers,
      json: {
        class: [{ type_id: 7, type_name: '剧情' }],
        list: [item],
        page: 1,
        pagecount: 1,
        total: 1,
      },
    })
  })
}

test('关闭 TMDB 时可从源浏览器固定分类，刷新保留并准确返回目录', async ({ page }) => {
  await configure(page, false)
  let tmdb = 0
  await page.route('https://tmdb.example/**', route => {
    tmdb++
    return route.abort()
  })
  await page.goto('/browse?source=a&category=7')
  await page.getByRole('button', { name: '固定到首页' }).click()
  await expect(page.getByRole('button', { name: '取消固定' })).toBeVisible()
  await page.goto('/')
  const all = page.getByRole('link', { name: '查看全部 · 测试源 · 剧情' })
  await expect(all).toBeVisible()
  await page.reload()
  await expect(page.getByText('固定分类影片', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: /固定分类影片/ })).toHaveAttribute(
    'href',
    '/play/cms/a/123',
  )
  await expectNoDocumentOverflow(page)
  await all.click()
  await expect(page).toHaveURL(/\/browse\?source=a&category=7$/)
  expect(tmdb).toBe(0)
})

test('固定智能筛选，独立管理地区、综艺、周历，指定日期打开详情', async ({ page }, testInfo) => {
  test.setTimeout(60000)
  if (testInfo.project.name === 'mobile') await page.setViewportSize({ width: 430, height: 900 })
  await page.emulateMedia({
    colorScheme: testInfo.project.name === 'tablet' ? 'dark' : 'light',
    reducedMotion: 'reduce',
  })
  await configure(page, true)
  const calendarDates: string[] = []
  let hiddenHistoryRequests = 0
  await page.route('https://tmdb.example/**', route => {
    const url = new URL(route.request().url())
    const { pathname, searchParams } = url
    const json = (data: unknown) => route.fulfill({ headers, json: data })
    const list = (results: unknown[]) =>
      json({ results, total_results: results.length, total_pages: 1, page: 1 })
    if (pathname.includes('/999/')) hiddenHistoryRequests++
    if (pathname.includes('/genre/')) return json({ genres: [] })
    if (pathname.includes('/configuration/'))
      return json([{ iso_3166_1: 'CN', native_name: '中国大陆', english_name: 'China' }])
    if (pathname === '/3/tv/33')
      return json({
        id: 33,
        name: '新番详情',
        seasons: [],
        first_air_date: '2025-01-01',
        genres: [],
        credits: { cast: [] },
      })
    if (!pathname.includes('/discover/')) return list([])
    if (searchParams.has('air_date.gte')) {
      const start = searchParams.get('air_date.gte')!
      expect(searchParams.get('air_date.lte')).toBe(start)
      expect(searchParams.get('with_genres')).toBe('16')
      calendarDates.push(start)
      return list([{ id: 33, name: '新番 ' + start, first_air_date: '2025-01-01' }])
    }
    if (searchParams.get('with_genres') === '10764|10767')
      return list([{ id: 22, name: '综艺结果' }])
    if (searchParams.get('with_origin_country') === 'CN') {
      return pathname.endsWith('/movie') ? list([{ id: 11, title: '地区结果' }]) : list([])
    }
    return pathname.endsWith('/tv') ? list([{ id: 44, name: '筛选结果' }]) : list([])
  })
  await page.goto('/search?mode=tmdb')
  await page.getByRole('button', { name: '剧集', exact: true }).click()
  await page.getByRole('button', { name: '固定到首页' }).click()
  await expect(page.getByRole('button', { name: '取消固定' })).toBeVisible()
  await page.goto('/')
  await expect(page.getByRole('link', { name: /筛选结果/ })).toHaveAttribute('href', '/media/tv/44')
  expect(calendarDates).toHaveLength(0)
  const open = page.getByRole('button', { name: '管理首页栏目' })
  const dialog = page.getByRole('dialog', { name: '管理首页栏目' })
  const save = dialog.getByRole('button', { name: '保存栏目' })
  await open.click()
  for (const name of ['每周新番', '综艺榜单', '地区片单']) {
    await dialog.getByRole('button', { name, exact: true }).click()
  }
  await dialog.getByRole('button', { name: '上移每周新番' }).click()
  await dialog.getByRole('button', { name: '隐藏剧集' }).click()
  await expectNoDocumentOverflow(page)
  await page.screenshot({
    path: testInfo.outputPath('manage-home.png'),
    animations: 'disabled',
    scale: 'css',
  })
  await save.click()
  await expect(page.getByRole('link', { name: /综艺结果/ })).toHaveAttribute('href', '/media/tv/22')
  await expect(page.getByRole('link', { name: /地区结果/ })).toHaveAttribute(
    'href',
    '/media/movie/11',
  )
  await page.reload()
  await expect(page.locator('section[aria-label] h2').first()).toHaveText('每周新番')
  await expect(page.getByText('筛选结果', { exact: true })).toHaveCount(0)
  const week = page.getByRole('region', { name: '每周新番' })
  await expect(week.getByRole('link')).toBeVisible()
  const days = week.getByRole('button', { pressed: false })
  const old = calendarDates.at(-1)
  const date = (await days.first().getAttribute('aria-label'))!.split(' ')[1]
  await days.first().click()
  await expect(week.getByText('新番 ' + date, { exact: true })).toBeVisible()
  await expect(week.getByText('新番 ' + old, { exact: true })).toHaveCount(0)
  expect(calendarDates.at(-1)).toBe(date)
  expect(hiddenHistoryRequests).toBe(0)
  await expectNoDocumentOverflow(page)
  await page.screenshot({
    path: testInfo.outputPath('calendar.png'),
    animations: 'disabled',
    scale: 'css',
  })
  await week.getByRole('link').click()
  await expect(page).toHaveURL(/\/media\/tv\/33$/)
  await expect(page.getByText('播放列表', { exact: true }).first()).toBeVisible()
  await page.goto('/')
  await open.click()
  await dialog.getByRole('button', { name: '重置栏目' }).click()
  await save.click()
  await page.reload()
  await expect(open).toBeVisible()
  await expect(week).toHaveCount(0)
  await expect(page.getByText('筛选结果', { exact: true })).toHaveCount(0)
})
