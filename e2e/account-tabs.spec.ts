import { expect, test, type Page } from '@playwright/test'

function member(username: string) {
  return {
    id: `m_${username}`,
    role: 'member',
    username,
    sourceIds: [username],
    blockedKeywords: [],
  }
}

function accountState(name: string) {
  const media = { sourceCode: name, sourceName: name, vodName: name + ' 的收藏', vodId: '1' }
  return {
    schemaVersion: 1,
    revision: 0,
    updatedAt: new Date().toISOString(),
    videoSources: [
      { id: name, name, url: `https://${name}.example/api.php/provide/vod`, isEnabled: true },
    ],
    subscriptions: [],
    searchHistory: [],
    favorites: [
      {
        id: 'cms_' + Buffer.from(name + '::1').toString('base64'),
        sourceType: 'cms',
        media,
        tags: [],
        watchStatus: 'not_watched',
        addedAt: 10,
        updatedAt: 10,
      },
    ],
    viewingHistory: [
      {
        recordType: 'cms',
        sourceCode: name,
        sourceName: name,
        vodId: '1',
        episodeIndex: 0,
        title: name + ' 的进度',
        imageUrl: '',
        timestamp: 20,
        duration: 120,
        playbackPosition: name === 'alpha' ? 21 : 48,
      },
    ],
  }
}

test('账号切换触发另一标签页重载，上一账号延迟写入不得串入新账号', async ({ page, context }) => {
  test.setTimeout(90000)
  let signedIn = 'alpha'
  let release!: () => void
  const hold = new Promise<void>(resolve => {
    release = resolve
  })
  const writes: { user: string; data: string }[] = []
  let pending = false
  let rejected = false

  async function connect(tab: Page) {
    await tab.route('**/api/storage-status', route =>
      route.fulfill({
        json: { configured: true, available: true, mode: 'server' },
      }),
    )
    await tab.route('**/api/auth/session', route =>
      route.fulfill({
        json: signedIn ? { authenticated: true, user: member(signedIn) } : { authenticated: false },
      }),
    )
    await tab.route('**/api/auth/logout', route => {
      expect(route.request().headers()['x-oki-user']).toBe('m_alpha')
      signedIn = ''
      return route.fulfill({ json: { success: true } })
    })
    await tab.route('**/api/auth/login', route => {
      signedIn = route.request().postDataJSON().username
      return route.fulfill({ json: { user: member(signedIn) } })
    })
    await tab.route('**/api/sync', async route => {
      const request = route.request()
      const user = request.headers()['x-oki-user']
      if (request.method() === 'PUT') {
        const data = request.postData() || ''
        writes.push({ user, data })
        if (user === 'm_alpha' && data.includes('仅甲搜索') && !pending) {
          pending = true
          await hold
          rejected = signedIn === 'beta'
        }
      }
      if (!signedIn || member(signedIn).id !== user) {
        return route.fulfill({ status: 401, json: { code: 'SESSION_CHANGED' } })
      }
      return route.fulfill({
        json:
          request.method() === 'PUT'
            ? { revision: 1 }
            : { empty: false, revision: 0, state: accountState(signedIn) },
      })
    })
    await tab.route(/\/proxy\?url=|\.example\/api\.php/, route =>
      route.fulfill({
        json: { list: [], page: 1, pagecount: 1, total: 0 },
      }),
    )
  }

  await connect(page)
  await page.goto('/settings/profile')
  await expect(page.getByText('alpha', { exact: true })).toBeVisible({ timeout: 15000 })
  await page.goto('/favorites')
  await expect(page.getByRole('link', { name: /alpha 的收藏/ })).toBeVisible({ timeout: 15000 })
  await page.goto('/search?mode=direct')
  const input = page.getByPlaceholder('搜索电影、剧集...')
  await expect(input).toBeVisible({ timeout: 15000 })
  const second = await context.newPage()
  await connect(second)
  await second.goto('/settings/profile')
  await expect(second.getByText('alpha', { exact: true })).toBeVisible()
  try {
    await page.bringToFront()
    await input.fill('仅甲搜索')
    await input.press('Enter')
    await expect.poll(() => pending, { timeout: 15000 }).toBe(true)
    await second.bringToFront()
    await second.getByRole('button', { name: '退出登录', exact: true }).click()
    await expect(second.getByLabel('家庭成员账号')).toBeVisible({ timeout: 15000 })
    await page.bringToFront()
    await expect(page).toHaveURL(/\/settings\/profile$/, { timeout: 15000 })
    await expect(page.getByLabel('家庭成员账号')).toBeVisible({ timeout: 15000 })
    await second.bringToFront()
    await second.getByLabel('家庭成员账号').fill('beta')
    await second.getByLabel('账号密码', { exact: true }).fill('example-password')
    await second.getByRole('button', { name: '登录', exact: true }).click()
    for (const tab of [second, page]) {
      await tab.bringToFront()
      await expect(tab.getByText('beta', { exact: true })).toBeVisible({ timeout: 15000 })
    }
    release()
    await expect.poll(() => rejected).toBe(true)
    await page.goto('/favorites')
    await expect(page.getByRole('link', { name: /beta 的收藏/ })).toBeVisible({ timeout: 15000 })
    await expect(page.getByRole('link', { name: /alpha 的收藏/ })).toHaveCount(0)
    await page.goto('/history')
    await expect(page.getByRole('link', { name: /beta 的进度/ })).toBeVisible({ timeout: 15000 })
    await expect(page.getByRole('link', { name: /alpha 的进度/ })).toHaveCount(0)
    await page.goto('/search?mode=direct')
    await input.fill('仅乙搜索')
    await input.press('Enter')
    await expect
      .poll(() => writes.some(w => w.user === 'm_beta' && w.data.includes('仅乙搜索')), {
        timeout: 15000,
      })
      .toBe(true)
    for (const write of writes) {
      expect(['m_alpha', 'm_beta']).toContain(write.user)
      expect(write.data).not.toMatch(write.user === 'm_alpha' ? /beta|仅乙搜索/ : /alpha|仅甲搜索/)
    }
  } finally {
    release()
    await second.close()
  }
})
