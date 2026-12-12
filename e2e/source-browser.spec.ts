import { expect, test, type Page } from '@playwright/test'
import { cmsVod, disableProxy, expectNoDocumentOverflow, seedLocalStorage } from './helpers'

async function prepareSources(page: Page, respond: (url: URL) => object | null) {
  await seedLocalStorage(page, 'ouonnki-tv-api-store', {
    version: 6,
    state: {
      videoAPIs: ['停用源', '甲源', '乙源'].map((name, index) => ({
        id: `source-${index}`,
        name,
        url: `https://source-${index}.example/api.php/provide/vod`,
        isEnabled: index !== 0,
        retry: 0,
      })),
    },
  })
  await page.route('**/api.php/provide/vod*', async route => {
    const data = respond(new URL(route.request().url()))
    await route.fulfill({
      status: data ? 200 : 503,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify(data),
    })
  })
  await disableProxy(page)
}

function films(prefix: string, offset: number, length: number) {
  return Array.from({ length }, (_, index) => {
    const id = String(offset + index + 1)
    return cmsVod({ vod_id: id, vod_name: prefix + id })
  })
}

// 模拟固定每页 20 部的源，响应不受客户端展示页大小影响。
function sourcePage(params: URLSearchParams, prefix: string, total: number) {
  const page = Number(params.get('pg') || '1')
  const offset = (page - 1) * 20
  return {
    page,
    pagecount: String(Math.ceil(total / 20)),
    total: String(total),
    list: films(prefix, offset, Math.min(20, total - offset)),
  }
}

async function expectFilms(page: Page, prefix: string, first: number, last: number) {
  const titles = Array.from({ length: last - first + 1 }, (_, i) => prefix + (first + i))
  await expect(page.locator('a[href^="/play/cms/"] p')).toHaveText(titles)
}

test('源浏览器：固定 20 部的源连续展示 24、24、5 部，原源播放后返回并切源', async ({ page }) => {
  await prepareSources(page, ({ hostname, searchParams: params }) => {
    const second = hostname === 'source-2.example'
    // 两源分类 ID 相同，乙源仅通过 ac=list 返回分类。
    const categories = [{ type_id: 7, type_name: second ? '剧集' : '电影' }]
    if (params.get('ac') === 'list') return { class: categories, list: [] }
    if (params.has('wd') || params.get('ac') !== 'videolist') return null
    if (params.has('ids')) {
      if (!second || params.get('ids') !== '41') return null
      const item = cmsVod({
        vod_id: '41',
        vod_name: '乙源剧集41',
        vod_play_url: '第01集$https://source-2.example/play/01.m3u8',
      })
      return { list: [item] }
    }
    const prefix = (second ? '乙源' : '甲源') + (params.get('t') === '7' ? '剧集' : '全部')
    return {
      class: second ? undefined : categories,
      limit: '20',
      ...sourcePage(params, prefix, 53),
    }
  })
  let playlistRequested = false
  await page.route('https://source-2.example/play/01.m3u8', async route => {
    playlistRequested = true
    await route.fulfill({
      contentType: 'application/vnd.apple.mpegurl',
      headers: { 'access-control-allow-origin': '*' },
      body: '#EXTM3U\n#EXT-X-TARGETDURATION:2\n#EXT-X-ENDLIST',
    })
  })
  // 部署环境若已配置 TMDB，首页默认为智能推荐。此用例验证 CMS 首页的入口。
  const tmdb = page.getByRole('switch', { name: 'TMDB 智能模式' })
  if ((await tmdb.getAttribute('aria-checked')) === 'true') await tmdb.click()
  await expect(tmdb).toHaveAttribute('aria-checked', 'false')
  await page.goto('/')
  await page.getByRole('link', { name: '查看全部 · 乙源' }).click()
  const source = page.getByRole('combobox', { name: '视频源' })
  await expect(source).toContainText('乙源')
  const category = page.getByRole('button', { name: '剧集' })
  await category.click()
  await expectFilms(page, '乙源剧集', 1, 24)
  const next = page.getByRole('button', { name: '下一页' })
  await next.click()
  await expectFilms(page, '乙源剧集', 25, 48)
  await expectNoDocumentOverflow(page)
  // 第 41 部属于源的第 3 页，在展示的第 2 页仍应链接到原源与原 ID。
  await page.getByRole('link', { name: /乙源剧集41/ }).click()
  await expect(page).toHaveURL(/\/play\/cms\/source-2\/41$/)
  await expect(page.getByText('选集', { exact: true })).toBeVisible({ timeout: 15_000 })
  await expect.poll(() => playlistRequested).toBe(true)
  await page.goBack()
  await expect(page).toHaveURL(/\/browse\?.*category=7/)
  await expect(page).toHaveURL(/[?&]page=2/)
  await expectFilms(page, '乙源剧集', 25, 48)
  await expect(category).toHaveAttribute('aria-pressed', 'true')
  await next.click()
  await expectFilms(page, '乙源剧集', 49, 53)
  await expect(next).toBeDisabled()

  await source.click()
  await expect(page.getByRole('option', { name: '停用源' })).toHaveCount(0)
  await page.getByRole('option', { name: '甲源' }).click()
  await expectFilms(page, '甲源全部', 1, 24)
  await expect(page.getByRole('button', { name: '电影' })).toBeVisible()
  await expect(category).toHaveCount(0)
})

test('源浏览器：失效源回退，重试后在无分类目录翻到空页并返回', async ({ page }) => {
  let failed = true
  await prepareSources(page, ({ hostname, searchParams: params }) => {
    if (failed || hostname !== 'source-1.example' || params.has('t')) return null
    if (params.get('ac') === 'list') return null
    if (params.get('pg') === '2') return { list: [], page: 2 }
    return { list: films('甲源影片', 0, 24), page: 1 }
  })
  await page.goto('/browse?source=source-0&category=7&page=2')
  const retry = page.getByRole('button', { name: '重试' })
  await expect(retry).toBeVisible()
  failed = false
  await retry.click()
  await expectFilms(page, '甲源影片', 1, 24)
  await page.getByRole('button', { name: '下一页' }).click()
  await expect(page.getByText('本页暂无影片')).toBeVisible()
  await page.getByRole('button', { name: '上一页' }).click()
  await expectFilms(page, '甲源影片', 1, 24)
})

test('源浏览器：侧栏进入无源状态，可前往视频源设置', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Toggle Sidebar' }).click()
  await page.getByRole('link', { name: '源浏览器', exact: true }).click()
  await expect(page).toHaveURL(/\/browse$/)
  await expectNoDocumentOverflow(page)
  await page.getByRole('link', { name: '管理视频源' }).click()
  await expect(page).toHaveURL(/\/settings\/source$/)
  await expect(page.getByRole('region', { name: '视频源列表' })).toBeVisible()
})

test('源浏览器：展开更多分类，跳页并刷新，再切回全部', async ({ page }) => {
  await prepareSources(page, ({ searchParams: params }) => {
    const category = params.get('t') || '全部'
    return {
      class: Array.from({ length: 12 }, (_, index) => ({
        type_id: index + 1,
        type_name: `类型${index + 1}`,
      })),
      // 省略 limit，按源第 1 页推断，400 部应折为 17 页。
      ...sourcePage(params, category + ' · ', 400),
    }
  })
  await page.goto('/browse/')
  const filters = page.getByRole('group', { name: '影片分类' })
  await filters.getByRole('button', { name: '更多' }).click()
  const last = filters.getByRole('button', { name: '类型12' })
  await last.click()
  await expectFilms(page, '12 · ', 1, 24)
  await expect(page.getByLabel('页码')).toHaveAttribute('max', '17')
  await page.getByLabel('页码').fill('17')
  await page.getByRole('button', { name: '跳转' }).click()
  await expectFilms(page, '12 · ', 385, 400)
  await page.reload()
  await expect(last).toHaveAttribute('aria-pressed', 'true')
  await expectFilms(page, '12 · ', 385, 400)
  await filters.getByRole('button', { name: '全部' }).click()
  await expectFilms(page, '全部 · ', 1, 24)
})
