import { expect, test, type Page } from '@playwright/test'
import { cmsVod, expectNoDocumentOverflow, seedLocalStorage } from './helpers'

const account = (username: string) => ({
  id: 'm_' + username, role: 'member', username, sourceIds: [username], blockedKeywords: ['隐藏'],
})

const source = (id: string) => ({
  id, name: id + ' 授权源', isEnabled: true, url: `https://${id}.example/api.php/provide/vod`,
})

async function prepare(page: Page) {
  const writes: { user: string; terms: string[] }[] = []
  const requests: string[] = []
  let username = ''
  let rejectWrites = false
  await page.route('**/runtime-config.js', route => route.fulfill({
    contentType: 'application/javascript',
    body: 'globalThis.__OKI_RUNTIME_CONFIG__=' + JSON.stringify({
      OKI_DISABLE_ANALYTICS: 'true', OKI_TMDB_API_TOKEN: '', OKI_ACCESS_PASSWORD: '',
      OKI_INITIAL_VIDEO_SOURCES: JSON.stringify([source('seed')]),
      OKI_INITIAL_CONFIG: JSON.stringify({ settings: { network: { isProxyEnabled: false } } }),
    }),
  }))
  await page.route('**/api/storage-status', route =>
    route.fulfill({ json: { configured: true, available: true, mode: 'server' } }))
  await page.route('**/api/auth/login', route => {
    username = route.request().postDataJSON().username
    return route.fulfill({ json: { user: account(username) } })
  })
  await page.route('**/api/auth/logout', route => {
    username = ''
    return route.fulfill({ json: { success: true } })
  })
  await page.route('**/api/auth/session', route => route.fulfill({
    json: username ? { authenticated: true, user: account(username) } : { authenticated: false },
  }))
  await page.route('**/api/sync', route => {
    const user = route.request().headers()['x-oki-user']
    if (!username || user !== account(username).id) return route.fulfill({ status: 401, json: {} })
    if (route.request().method() === 'PUT') {
      if (rejectWrites) return route.abort()
      const terms = route.request().postDataJSON().searchHistory.map((item: { content: string }) => item.content)
      writes.push({ user, terms })
      return route.fulfill({ json: { revision: 1 } })
    }
    return route.fulfill({ json: { empty: false, revision: 0, state: {
      schemaVersion: 1, revision: 0, updatedAt: new Date().toISOString(),
      favorites: [], viewingHistory: [], searchHistory: [], videoSources: [source(username)], subscriptions: [],
    } } })
  })
  await page.route('**/api.php/provide/vod*', route => {
    const url = new URL(route.request().url())
    requests.push(url.hostname)
    const list = [cmsVod({ vod_id: '1', vod_name: '可见电影' }), cmsVod({ vod_id: '2', vod_name: '隐藏电影' })]
      .filter(item => !url.searchParams.has('ids') || item.vod_id === url.searchParams.get('ids'))
    return route.fulfill({
      headers: { 'access-control-allow-origin': '*' }, json: { list, page: 1, pagecount: 1, total: 2 },
    })
  })
  const login = async (name: string) => {
    await page.getByLabel('家庭成员账号').fill(name)
    await page.getByLabel('账号密码', { exact: true }).fill('test-password')
    await page.getByRole('button', { name: '登录', exact: true }).click()
    await expect(page.getByText(name, { exact: true })).toBeVisible({ timeout: 15000 })
  }
  const logout = async () => {
    await page.goto('/settings/profile')
    await page.getByRole('button', { name: '退出登录', exact: true }).click()
    await expect(page.getByLabel('家庭成员账号')).toBeVisible()
  }
  return { login, logout, writes, requests, offline(value: boolean) { rejectWrites = value } }
}

test('家庭成员只使用获准的源，过滤搜索、详情和未授权的播放链接', async ({ page }) => {
  const app = await prepare(page)
  await page.goto('/settings/profile')
  await app.login('alpha')
  await expectNoDocumentOverflow(page)
  await expect(page.getByText('备份与迁移')).toHaveCount(0)
  await page.goto('/settings/source')
  await expect(page.getByText('alpha 授权源', { exact: true })).toBeVisible()
  await expect(page.getByText('seed 授权源')).toHaveCount(0)
  await page.goto('/search?mode=direct&q=电影')
  await expect(page.getByText('可见电影', { exact: true })).toBeVisible()
  await expect(page.getByText('隐藏电影', { exact: true })).toHaveCount(0)
  await page.goto('/play/cms/alpha/2')
  await expect(page.getByText('该内容不在当前账号的可见范围内')).toBeVisible()
  await page.goto('/play/cms/seed/2')
  await expect(page.getByText(/未找到对应视频源配置/)).toBeVisible()
  expect(app.requests.every(host => host === 'alpha.example')).toBe(true)
})

test('切换成员后保留各自的收藏、播放进度、离线搜索修改，重连只提交当前账号', async ({ page }) => {
  test.setTimeout(90_000)
  const app = await prepare(page)
  const now = Date.now()
  await seedLocalStorage(page, 'oki:m_alpha:ouonnki-tv-favorites-store', {
    version: 2, state: { favorites: [{
      id: 'cms_YWxwaGE6OjE=', addedAt: now, updatedAt: now, tags: [], watchStatus: 'not_watched',
      sourceType: 'cms', media: { sourceCode: 'alpha', sourceName: 'alpha 授权源', vodName: '甲的收藏', vodId: '1' },
    }] },
  })
  await seedLocalStorage(page, 'oki:m_alpha:ouonnki-tv-viewing-history', {
    version: 3, state: { viewingHistory: [{
      recordType: 'cms', title: '甲的进度', imageUrl: '', episodeIndex: 0, sourceCode: 'alpha',
      vodId: '1', sourceName: 'alpha 授权源', timestamp: now, playbackPosition: 42, duration: 120,
    }] },
  })
  await page.goto('/settings/profile')
  await app.login('alpha')
  await page.goto('/favorites')
  await expect(page.getByRole('link', { name: /甲的收藏/ })).toBeVisible()
  await page.goto('/history')
  await expect(page.getByRole('link', { name: /甲的进度/ })).toBeVisible()
  await page.goto('/search?mode=direct')
  app.offline(true)
  await page.getByPlaceholder('搜索电影、剧集...').fill('甲的离线搜索')
  await page.getByPlaceholder('搜索电影、剧集...').press('Enter')
  await expect(page.getByText('可见电影', { exact: true })).toBeVisible()
  await app.logout()
  app.offline(false)
  await app.login('beta')
  await page.goto('/favorites')
  await expect(page.getByText('暂无收藏内容', { exact: true })).toBeVisible()
  await expect(page.getByText('甲的收藏')).toHaveCount(0)
  await page.goto('/history')
  await expect(page.getByText('暂无观看历史', { exact: false })).toBeVisible()
  await app.logout()
  await app.login('alpha')
  await expect.poll(() => app.writes.some(w => w.user === 'm_alpha' && w.terms.includes('甲的离线搜索'))).toBe(true)
  expect(app.writes.filter(w => w.user === 'm_beta').every(w => w.terms.length === 0)).toBe(true)
})
