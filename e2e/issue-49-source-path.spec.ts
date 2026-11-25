import { expect, test } from '@playwright/test'

const sourceUrl = 'http://localhost:9999/api/provide/vod'

test('自定义搜索路径避免视频源 URL 双重拼接', async ({ page }) => {
  await page.goto('/settings/system')
  const proxySwitch = page.getByLabel('启用请求代理')
  await expect(proxySwitch).toBeVisible()
  if ((await proxySwitch.getAttribute('aria-checked')) === 'true') {
    await proxySwitch.click()
  }
  await expect(proxySwitch).toHaveAttribute('aria-checked', 'false')

  await page.goto('/settings/source')
  await page.getByRole('button', { name: '添加视频源', exact: true }).click()

  const dialog = page.getByRole('dialog', { name: '添加视频源' })
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('视频源名称').fill('Issue 49 源')
  await dialog.getByLabel('视频源 URL', { exact: true }).fill(sourceUrl)
  await dialog.getByRole('button', { name: '高级选项' }).click()
  await dialog.getByTestId('video-source-search-path').fill('/api/provide/vod/?ac=videolist&wd=')
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await expect(dialog).toBeHidden()

  const searchRequests: string[] = []
  await page.route('**/api/provide/vod*', async route => {
    searchRequests.push(route.request().url())
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: {
        'access-control-allow-origin': '*',
      },
      body: JSON.stringify({
        list: [
          {
            vod_id: 'e2e-49',
            vod_name: 'E2E 测试影片',
            vod_pic: '',
            vod_year: '2026',
            type_name: '电影',
            vod_play_url: '',
            vod_play_from: '',
          },
        ],
        page: 1,
        pagecount: 1,
        total: 1,
      }),
    })
  })

  await page.goto('/search?mode=direct')
  const searchInput = page.getByPlaceholder('搜索电影、剧集...')
  await searchInput.fill('xx')
  await searchInput.press('Enter')

  await expect.poll(() => searchRequests.length).toBe(1)
  const requestUrl = new URL(searchRequests[0])
  expect(`${requestUrl.origin}${requestUrl.pathname}`).toBe(sourceUrl)
  expect(requestUrl.searchParams.get('ac')).toBe('videolist')
  expect(requestUrl.searchParams.get('wd')).toBe('xx')
  expect(requestUrl.href).toBe(`${sourceUrl}?ac=videolist&wd=xx`)
  await expect(page.getByText('E2E 测试影片', { exact: true })).toBeVisible()
})
