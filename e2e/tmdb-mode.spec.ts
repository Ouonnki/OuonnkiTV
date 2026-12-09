import { expect, test, type Route } from '@playwright/test'

/** TMDB 标准条目（list 接口 results 元素） */
function tmdbItem(id: number, title: string, mediaType: 'movie' | 'tv' = 'movie') {
  return {
    id,
    media_type: mediaType,
    title: mediaType === 'movie' ? title : undefined,
    name: mediaType === 'tv' ? title : undefined,
    poster_path: `/poster-${id}.jpg`,
    backdrop_path: `/backdrop-${id}.jpg`,
    vote_average: 8.2,
    overview: 'E2E 概要',
    release_date: mediaType === 'movie' ? '2026-01-01' : undefined,
    first_air_date: mediaType === 'tv' ? '2026-01-01' : undefined,
  }
}

function tmdbList(items: unknown[]) {
  return { page: 1, total_pages: 1, total_results: items.length, results: items }
}

async function mockTmdbApi(page: import('@playwright/test').Page) {
  const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
  await page.route('**api.themoviedb.org/**', async (route: Route) => {
    const url = route.request().url()
    const json = (body: unknown) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: CORS,
        body: JSON.stringify(body),
      })

    if (url.includes('/trending/')) return json(tmdbList([tmdbItem(101, 'E2E 热门趋势')]))
    if (url.includes('/movie/now_playing')) return json(tmdbList([tmdbItem(102, 'E2E 正在热映')]))
    if (url.includes('/movie/popular')) return json(tmdbList([tmdbItem(103, 'E2E 热门电影')]))
    if (url.includes('/movie/top_rated')) return json(tmdbList([tmdbItem(104, 'E2E 高分电影')]))
    if (url.includes('/movie/upcoming')) return json(tmdbList([tmdbItem(105, 'E2E 即将上映')]))
    if (url.includes('/tv/airing_today')) return json(tmdbList([tmdbItem(106, 'E2E 今日播出', 'tv')]))
    if (url.includes('/tv/popular')) return json(tmdbList([tmdbItem(107, 'E2E 热门剧集', 'tv')]))
    if (url.includes('/tv/top_rated')) return json(tmdbList([tmdbItem(108, 'E2E 高分剧集', 'tv')]))
    if (url.includes('/search/')) return json(tmdbList([tmdbItem(109, 'E2E 搜索结果')]))
    if (url.includes('/genre/')) return json({ genres: [] })
    if (url.includes('/configuration/')) return json([])
    if (url.includes('/movie/1?') || url.endsWith('/movie/1')) {
      // 详情（append_to_response=credits,images,videos,recommendations,keywords）
      return json({
        ...tmdbItem(1, 'E2E 详情影片'),
        runtime: 120,
        genres: [{ id: 1, name: '剧情' }],
        status: 'Released',
        production_companies: [],
        production_countries: [],
        spoken_languages: [],
        credits: { cast: [{ id: 11, name: 'E2E 演员', profile_path: null, character: '主角' }] },
        images: { logos: [], backdrops: [], posters: [] },
        videos: { results: [] },
        recommendations: tmdbList([tmdbItem(2, 'E2E 推荐影片')]),
        keywords: { keywords: [] },
      })
    }
    if (url.includes('/images')) {
      return json({ logos: [], backdrops: [], posters: [] })
    }
    return json(tmdbList([]))
  })
  // 海报图 404 不影响断言
  await page.route('**image.tmdb.org/**', route => route.abort())
}

async function enableTmdb(page: import('@playwright/test').Page) {
  await page.goto('/settings/system')
  await page.getByPlaceholder('输入 TMDB API Token').fill('e2e-token')
  const tmdbSwitch = page.getByRole('switch', { name: 'TMDB 智能模式' })
  await tmdbSwitch.click()
  await expect(tmdbSwitch).toHaveAttribute('aria-checked', 'true')
  await page.reload()
  await expect(tmdbSwitch).toHaveAttribute('aria-checked', 'true')
}

test('TMDB 模式：首页渲染各内容轮播', async ({ page }) => {
  await mockTmdbApi(page)
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await enableTmdb(page)

  await page.goto('/')
  for (const title of ['正在热映', '最受欢迎的电影', '口碑最佳的电影', '即将上映', '今日播出']) {
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
  }
  await expect(page.getByRole('link', { name: /E2E 正在热映/ }).first()).toBeVisible()
})

test('TMDB 模式：智能搜索返回结果', async ({ page }) => {
  await mockTmdbApi(page)
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await enableTmdb(page)

  await page.goto('/search')
  const input = page.getByPlaceholder('搜索电影、剧集...')
  await input.fill('E2E')
  await input.press('Enter')

  await expect(page).toHaveURL(/q=E2E/)
  await expect(page.getByRole('link', { name: /E2E 搜索结果/ }).first()).toBeVisible()
})

test('TMDB 模式：详情页收藏 → 收藏页可见', async ({ page }) => {
  await mockTmdbApi(page)
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await enableTmdb(page)

  await page.goto('/media/movie/1')
  // 与 player.spec 同理：CI 并行挤占下详情页冷渲染可能超过默认 5s expect 超时（本用例曾 flaky 后重试通过）
  await expect(page.getByText('E2E 详情影片', { exact: true }).first()).toBeVisible({ timeout: 15_000 })

  await page.getByRole('button', { name: '加入收藏' }).first().click()
  // 移动端是 aria-label variant（取消收藏），桌面端是文本 variant（已加入收藏）
  await expect(page.getByRole('button', { name: /取消收藏|已加入收藏/ }).first()).toBeVisible()

  await page.goto('/favorites')
  await expect(page.getByRole('link', { name: /E2E 详情影片/ }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: /全部/ })).toContainText('1')
})
