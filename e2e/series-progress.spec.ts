import { expect, test, type Page } from '@playwright/test'
import { expectNoDocumentOverflow, seedLocalStorage } from './helpers'

const source = {
  id: 'series',
  name: '样例源',
  url: 'https://series.example/api.php/provide/vod',
  isEnabled: true,
}
const favorite = {
  id: 'watch',
  addedAt: 30,
  updatedAt: 30,
  sourceType: 'cms',
  watchStatus: 'watching',
  tags: [],
  media: {
    sourceCode: source.id,
    sourceName: source.name,
    vodName: '每周追剧',
    vodId: '101',
    typeName: '剧集',
  },
}
const last = {
  recordType: 'cms',
  title: '每周追剧',
  sourceCode: source.id,
  sourceName: source.name,
  vodId: '101',
  episodeIndex: 7,
  episodeName: '第8集',
  timestamp: Date.now(),
  playbackPosition: 96,
  duration: 100,
  imageUrl:
    'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270"><rect width="100%" height="100%" fill="steelblue"/></svg>',
}
const fullList = ['第10集', '第9集', '第8集', '第7集', '第10集', '第11集预告']

async function prepare(page: Page, watching = true) {
  await seedLocalStorage(page, 'ouonnki-tv-viewing-history', {
    version: 3,
    state: {
      viewingHistory: [
        { ...last, timestamp: last.timestamp - 1000, episodeIndex: 6, episodeName: '第7集' },
        last,
      ],
    },
  })
  await seedLocalStorage(page, 'ouonnki-tv-api-store', {
    version: 6,
    state: { videoAPIs: [source] },
  })
  if (watching)
    await seedLocalStorage(page, 'ouonnki-tv-favorites-store', {
      version: 2,
      state: {
        favorites: [
          favorite,
          {
            ...favorite,
            id: 'ignored',
            watchStatus: 'completed',
            media: { ...favorite.media, vodId: '202', vodName: '已完结' },
          },
        ],
      },
    })
  const requests: string[] = []
  let labels = fullList
  await page.route(/\/proxy\?url=|series\.example/, route => {
    const req = new URL(route.request().url())
    const id = new URL(req.searchParams.get('url') || req.href).searchParams.get('ids')
    if (!id)
      return route.fulfill({
        json: { list: [{ vod_id: '555', vod_name: '片库样例' }], page: 1, pagecount: 1, total: 1 },
      })
    if (id) requests.push(id)
    return route.fulfill({
      json: {
        list:
          id && labels.length
            ? [
                {
                  vod_id: id,
                  vod_name: last.title,
                  type_name: '连续剧',
                  vod_play_url: labels
                    .map((label, i) => `${label}$https://media.example/${i}.m3u8`)
                    .join('#'),
                },
              ]
            : [],
      },
    })
  })
  await page.route('**/media.example/**', route => route.abort())
  return {
    requests,
    setLabels: (next: string[]) => {
      labels = next
    },
  }
}

test('首页按剧续看，历史页保留分集，已确认的下一集指向源内实际位置', async ({ page }, testInfo) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  if (testInfo.project.name === 'mobile') await page.setViewportSize({ width: 430, height: 900 })
  await prepare(page, false)
  await page.goto('/')
  await expect(page.getByRole('link', { name: /每周追剧/ })).toHaveCount(1)
  const next = page.getByRole('link', { name: /下一集 · 第9集/ })
  await expect(next).toHaveAttribute('href', /\/play\/cms\/series\/101\?ep=1&episodeName=/)
  await expectNoDocumentOverflow(page)
  await page.screenshot({ path: testInfo.outputPath('continue.png'), animations: 'disabled' })
  await next.click()
  await expect(page).toHaveURL(/\/play\/cms\/series\/101\?ep=1&episodeName=/)
  await page.goto('/history')
  await expect(page.getByRole('link', { name: /每周追剧/ })).toHaveCount(2)
})

test('在看剧更新按集号去重，回前台限频，手动刷新失败保留上次结果', async ({ page }, testInfo) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  if (testInfo.project.name === 'mobile') await page.setViewportSize({ width: 430, height: 900 })
  const feed = await prepare(page)
  feed.setLabels(['第7集', '第8集'])
  await page.goto('/favorites')
  await expect(page.getByText('已看至第 8 集')).toBeVisible()
  await expect(page.getByText('片源已上架至第 8 集')).toBeVisible()
  expect(feed.requests).toEqual(['101'])
  feed.setLabels(fullList)
  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
  const refresh = page.getByRole('button', { name: '刷新在看' })
  await refresh.click()
  await expect(page.getByText('2 集未看')).toBeVisible()
  await expect(page.getByText('片源已上架至第 10 集')).toBeVisible()
  expect(feed.requests).toEqual(['101', '101'])
  await expectNoDocumentOverflow(page)
  await page.screenshot({ path: testInfo.outputPath('watching.png'), animations: 'disabled' })
  feed.setLabels([])
  await refresh.click()
  await expect(page.getByText('刷新失败，显示上次结果')).toBeVisible()
  await expect(page.getByText('2 集未看')).toBeVisible()
})

test('隐藏历史后首页没有续看和下一集入口，也不请求已看剧详情', async ({ page }) => {
  await seedLocalStorage(page, 'ouonnki-tv-setting-store', {
    version: 14,
    state: { playback: { isViewingHistoryEnabled: true, isViewingHistoryVisible: false } },
  })
  const feed = await prepare(page, false)
  await page.goto('/')
  await expect(page.getByRole('link', { name: /片库样例/ }).first()).toBeVisible()
  await expect(page.getByRole('heading', { name: '继续观看' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: /下一集/ })).toHaveCount(0)
  expect(feed.requests).toEqual([])
})

test('TMDB 预计播出与可播放集数分开，尚无历史时提供选源入口', async ({ page }) => {
  await seedLocalStorage(page, 'ouonnki-tv-setting-store', {
    version: 14,
    state: { system: { tmdbApiToken: 'test-token', tmdbEnabled: true, tmdbLanguage: 'zh-CN' } },
  })
  await seedLocalStorage(page, 'ouonnki-tv-favorites-store', {
    version: 2,
    state: {
      favorites: [
        {
          ...favorite,
          sourceType: 'tmdb',
          id: 'tmdb_tv_99',
          media: { id: 99, title: '追更剧', mediaType: 'tv', posterPath: null },
        },
      ],
    },
  })
  await page.route('**/api.themoviedb.org/**', route =>
    route.fulfill({
      json: {
        id: 99,
        next_episode_to_air: { season_number: 1, episode_number: 11, air_date: '2027-01-03' },
      },
      headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' },
    }),
  )
  await page.goto('/favorites')
  await expect(page.getByText('预计播出 2027-01-03 · S1E11')).toBeVisible()
  await expect(page.getByRole('link', { name: '去详情页选择片源' })).toHaveAttribute(
    'href',
    '/media/tv/99',
  )
  await expect(page.getByText(/片源已上架至/)).toHaveCount(0)
})
