import { expect, test, type Page } from '@playwright/test'
import { expectNoDocumentOverflow, seedLocalStorage } from './helpers'

const oldId = 'sub:feed:0'
const a = { id: 'fixed-a', name: '甲源', url: 'https://a.example/api.php/provide/vod' }
const b = { id: 'fixed-b', name: '乙源', url: 'https://b.example/api.php/provide/vod' }
const url = 'https://feed.example/list.json'

async function seed(page: Page) {
  const now = Date.now()
  await seedLocalStorage(page, 'ouonnki-tv-subscription-store', {
    version: 1,
    state: {
      subscriptionsVersion: 1,
      subscriptions: [
        {
          id: 'feed',
          name: '测试订阅',
          url,
          sourceCount: 1,
          refreshInterval: 0,
          lastRefreshedAt: new Date(now),
          lastRefreshSuccess: true,
          lastRefreshError: null,
          createdAt: new Date(now),
        },
      ],
    },
  })
  await seedLocalStorage(page, 'ouonnki-tv-api-store', {
    version: 6,
    state: { videoAPIs: [{ ...a, id: oldId, isEnabled: true }] },
  })
  await seedLocalStorage(page, 'ouonnki-tv-favorites-store', {
    version: 2,
    state: {
      favorites: [
        {
          id: `cms_${Buffer.from(`${oldId}::111`).toString('base64')}`,
          addedAt: now,
          updatedAt: now,
          sourceType: 'cms',
          watchStatus: 'watching',
          tags: [],
          media: { vodId: '111', vodName: '收藏影片', sourceCode: oldId, sourceName: a.name },
        },
      ],
    },
  })
  await seedLocalStorage(page, 'ouonnki-tv-viewing-history', {
    version: 3,
    state: {
      viewingHistory: [
        {
          recordType: 'cms',
          title: '历史剧集',
          sourceCode: oldId,
          sourceName: a.name,
          vodId: '222',
          timestamp: now,
          playbackPosition: 51,
          duration: 90,
          episodeIndex: 1,
          episodeName: '第 2 集',
          imageUrl: '',
        },
      ],
    },
  })
}

async function links(page: Page) {
  return page.evaluate(() => {
    const state = (key: string) => JSON.parse(localStorage.getItem(`ouonnki-tv-${key}`)!).state
    return [
      state('favorites-store').favorites[0].media.sourceCode,
      state('viewing-history').viewingHistory[0].sourceCode,
      state('viewing-history').viewingHistory[0].playbackPosition,
    ]
  })
}

async function refresh(page: Page) {
  const subscription = page.locator('#source-subscriptions details').filter({ hasText: '测试订阅' })
  await subscription.locator('summary').click()
  await subscription.getByRole('button', { name: '刷新订阅 测试订阅' }).click()
  await expect(page.getByRole('button', { name: '预览迁移' })).toBeVisible()
}

test('旧订阅重排后通过收藏和观看历史访问原视频源', async ({ page }) => {
  await seed(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const requests: string[] = []
  await page.route(/\/proxy\?url=|\.example\//, route => {
    const request = new URL(route.request().url())
    const target = new URL(request.searchParams.get('url') || request.href)
    if (target.href === url) return route.fulfill({ json: [b, a] })
    const id = target.searchParams.get('ids')
    if (id) requests.push(`${target.hostname}/${id}`)
    return route.fulfill({ json: { list: [] } })
  })
  await page.goto('/settings/source')
  await refresh(page)
  await page.goto('/favorites')
  await page.getByRole('link', { name: /收藏影片/ }).click()
  await expect.poll(() => requests, { timeout: 15000 }).toContain('a.example/111')
  await page.goto('/history')
  await page.getByRole('link', { name: /历史剧集/ }).click()
  await expect.poll(() => requests, { timeout: 15000 }).toContain('a.example/222')
  expect(requests.every(value => value.startsWith('a.example/'))).toBe(true)
})

test('预览、取消、迁移和恢复均保留进度', async ({ page }, testInfo) => {
  await seed(page)
  const mobile = testInfo.project.name === 'mobile'
  if (mobile) await page.setViewportSize({ width: 430, height: 880 })
  await page.emulateMedia({ colorScheme: mobile ? 'dark' : 'light', reducedMotion: 'reduce' })
  await page.route(/\/proxy\?url=|\.example\//, route => route.fulfill({ json: [b, a] }))
  await page.goto('/settings/source')
  await refresh(page)
  const stableId = await page.evaluate(
    () => JSON.parse(localStorage.getItem('ouonnki-tv-api-store')!).state.videoAPIs[1].id,
  )
  expect(stableId).toMatch(/^sub:feed:v2-/)
  await page.getByRole('button', { name: '预览迁移' }).click()
  const dialog = page.getByRole('dialog', { name: '预览视频源迁移' })
  await expect(dialog).toContainText('收藏影片')
  await expect(dialog).toContainText('历史剧集')
  await expectNoDocumentOverflow(page)
  await page.screenshot({ path: testInfo.outputPath('link-preview.png'), animations: 'disabled' })
  await dialog.getByRole('button', { name: '取消' }).click()
  expect(await links(page)).toEqual([oldId, oldId, 51])
  await page.getByRole('button', { name: '预览迁移' }).click()
  await dialog.getByRole('button', { name: '确认迁移 2 条记录' }).click()
  await expect.poll(() => links(page)).toEqual([stableId, stableId, 51])
  await page.reload()
  await page.getByRole('button', { name: '恢复关联' }).click()
  await page.getByRole('button', { name: '确认恢复' }).click()
  await expect.poll(() => links(page)).toEqual([oldId, oldId, 51])
})

test('上游移除视频源后保留记录，手动重新关联', async ({ page }, testInfo) => {
  await seed(page)
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.route(/\/proxy\?url=|\.example\//, route => route.fulfill({ json: [b] }))
  await page.goto('/settings/source')
  await refresh(page)
  expect(await links(page)).toEqual([oldId, oldId, 51])
  await page.goto('/favorites')
  await page.getByRole('link', { name: /收藏影片/ }).click()
  await page.getByText('重新关联视频源', { exact: true }).click()
  await expect(page).toHaveURL(/\/settings\/source#source-links$/)
  await page.getByRole('button', { name: '预览迁移' }).click()
  const dialog = page.getByRole('dialog', { name: '预览视频源迁移' })
  await expect(dialog.getByRole('button', { name: /确认迁移/ })).toBeDisabled()
  await page.screenshot({ path: testInfo.outputPath('relink.png'), animations: 'disabled' })
  await dialog.getByRole('combobox', { name: '甲源 的目标视频源' }).click()
  await page.getByRole('option', { name: /乙源/ }).click()
  await dialog.getByRole('button', { name: '确认迁移 2 条记录' }).click()
  const newId = await page.evaluate(
    () => JSON.parse(localStorage.getItem('ouonnki-tv-api-store')!).state.videoAPIs[0].id,
  )
  await expect.poll(() => links(page)).toEqual([newId, newId, 51])
  await expectNoDocumentOverflow(page)
})
