import { expect, test, type Page } from '@playwright/test'
import { expectNoDocumentOverflow, seedLocalStorage } from './helpers'

test.use({ permissions: ['clipboard-write', 'clipboard-read'] })

const history = {
  recordType: 'cms',
  title: '样例',
  imageUrl: '',
  episodeIndex: 2,
  sourceCode: 'source',
  sourceName: '本地源',
  vodId: '01',
  timestamp: 100,
  playbackPosition: 25,
  duration: 100,
}

async function prepare(page: Page) {
  await seedLocalStorage(page, 'ouonnki-tv-viewing-history', {
    version: 3,
    state: { viewingHistory: [history, { ...history, vodId: '02' }] },
  })
  await seedLocalStorage(page, 'ouonnki-tv-search-store', {
    version: 0,
    state: { searchHistory: [{ id: 'word', content: '记录', createdAt: 100, updatedAt: 200 }] },
  })
  await seedLocalStorage(page, 'ouonnki-tv-api-store', {
    version: 6,
    state: {
      videoAPIs: [
        { id: 'source', name: '本地源', url: 'https://a.example/vod', isEnabled: true },
        {
          id: 'private',
          name: '保密源',
          url: 'https://b.example/vod?token=private',
          isEnabled: true,
        },
      ],
    },
  })
  await page.goto('/settings/profile')
}

async function current(page: Page) {
  return page.evaluate(() => {
    const read = (name: string) => JSON.parse(localStorage.getItem(`ouonnki-tv-${name}`)!).state
    return {
      progress: read('viewing-history').viewingHistory.map(
        (item: { playbackPosition: number }) => item.playbackPosition,
      ),
      search: read('search-store').searchHistory.length,
      sources: read('api-store').videoAPIs.map((item: { name: string }) => item.name),
    }
  })
}

test('导出范围与默认脱敏', async ({ page }, testInfo) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  if (testInfo.project.name === 'mobile') await page.setViewportSize({ width: 430, height: 900 })
  await prepare(page)
  const section = page.getByRole('region', { name: '备份与迁移' })
  await section.getByRole('checkbox', { name: '观看历史与进度' }).click()
  await section.getByRole('checkbox', { name: '收藏' }).click()
  await section.getByRole('checkbox', { name: '搜索历史' }).click()
  await expectNoDocumentOverflow(page)
  await page.screenshot({ path: testInfo.outputPath('backup-scope.png'), animations: 'disabled' })
  await section.getByRole('button', { name: '复制文本' }).click()
  await expect(page.getByText('配置已复制到剪贴板')).toBeVisible()
  const text = await page.evaluate(() => navigator.clipboard.readText())
  expect(text).not.toContain('private')
  expect(text).not.toContain('tmdbApiToken')
  const data = JSON.parse(text)
  expect(data.videoSources.map((item: { name: string }) => item.name)).toEqual(['本地源'])
  expect(data.viewingHistory).toHaveLength(2)
  expect(data.searchHistory).toHaveLength(1)
  expect(data.favorites).toEqual([])
  expect(data.subscriptions).toEqual([])
})

test('导入文件先预览，取消不写入，只覆盖勾选的观看进度', async ({ page }, testInfo) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  if (testInfo.project.name === 'mobile') await page.setViewportSize({ width: 430, height: 900 })
  await prepare(page)
  const before = await current(page)
  const file = {
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        meta: { version: '4.0' },
        searchHistory: [],
        videoSources: [],
        viewingHistory: [{ ...history, playbackPosition: 75 }],
      }),
    ),
  }
  const input = page.getByLabel('导入配置文件')
  const dialog = page.getByRole('dialog', { name: '预览导入' })
  await input.setInputFiles(file)
  await expect(dialog).toContainText('重合 1')
  await dialog.getByRole('button', { name: '取消' }).click()
  await expect(dialog).toBeHidden()
  expect(await current(page)).toEqual(before)
  await input.setInputFiles(file)
  await dialog.getByRole('radio', { name: '覆盖' }).check()
  await expect(dialog).toContainText('移除 1')
  await expect(dialog).toContainText('受保护 1')
  await expectNoDocumentOverflow(page)
  await page.screenshot({ path: testInfo.outputPath('backup-preview.png'), animations: 'disabled' })
  await dialog.getByRole('checkbox', { name: '搜索历史' }).click()
  await dialog.getByRole('checkbox', { name: '视频源' }).click()
  await dialog.getByRole('button', { name: '确认覆盖' }).click()
  await expect(dialog).toBeHidden()
  expect(await current(page)).toEqual({ ...before, progress: [75] })
  await page.reload()
  await expect(page.getByRole('region', { name: '备份与迁移' })).toBeVisible()
  expect(await current(page)).toEqual({ ...before, progress: [75] })
})

test('通过 URL 预览旧版配置，重复合并不复制视频源', async ({ page }) => {
  await prepare(page)
  const url = 'https://example.test/config.json'
  await page.route(url, route =>
    route.fulfill({
      json: {
        settings: {},
        videoSources: [{ name: '旧源', url: 'https://old.example' }],
        meta: { version: '3.0' },
      },
      headers: { 'Access-Control-Allow-Origin': '*' },
    }),
  )
  const preview = page.getByRole('dialog', { name: '预览导入' })
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: 'URL', exact: true }).click()
    const input = page.getByRole('dialog', { name: '从 URL 导入个人配置' })
    await input.getByLabel('URL 地址').fill(url)
    await input.getByRole('button', { name: '导入配置' }).click()
    await expect(preview).toContainText(i === 0 ? '新增 1' : '重合 1')
    await preview.getByRole('button', { name: '确认合并' }).click()
    await expect(preview).toBeHidden()
    expect((await current(page)).sources.sort()).toEqual(['旧源', '本地源', '保密源'].sort())
  }
})
