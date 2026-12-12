import { expect, test, type Page } from '@playwright/test'
import { expectNoDocumentOverflow, seedLocalStorage } from './helpers'

const api = 'https://video.example/api.php/provide/vod'
const file = {
  name: 'source-preview.json',
  mimeType: 'application/json',
  buffer: Buffer.from(
    JSON.stringify({
      api_site: {
        series: { name: '剧集片库', api, detail: 'https://website.example' },
        old: { name: '已存在的标识', api },
        noApi: { name: '缺少地址' },
      },
      sites: [
        {
          key: 'film',
          name: '电影片库',
          type: 1,
          api: 'https://films.example/catalog?token=redacted',
        },
        { key: 'extension', name: '扩展内容', type: 3, api: 'csp_Example' },
      ],
    }),
  ),
}

function readSources(page: Page) {
  return page.evaluate(
    () => JSON.parse(localStorage.getItem('ouonnki-tv-api-store')!).state.videoAPIs,
  )
}

test('视频源文件预览：取消不写入，只确认有效条目，重新导入不会重复', async ({ page }) => {
  await seedLocalStorage(page, 'ouonnki-tv-api-store', {
    version: 6,
    state: { videoAPIs: [{ id: 'old', name: '原视频源', url: api, isEnabled: true }] },
  })
  await page.goto('/settings/source')
  const picker = page.getByLabel('导入视频源文件')
  const dialog = page.getByRole('dialog', { name: '从文件导入视频源' })
  await expect(page.getByRole('button', { name: '编辑 原视频源' })).toBeVisible()
  const before = await readSources(page)
  await picker.setInputFiles(file)
  await expect(dialog).toContainText('可导入 2 个')
  await expect(dialog).toContainText('跳过 3 个')
  await expect(dialog).toContainText('标识重复')
  await expect(dialog).toContainText('缺少接口地址')
  await expect(dialog).toContainText('不支持')
  await expect(dialog).toContainText('已忽略网页详情地址')
  await expect(dialog).not.toContainText('redacted')
  await expectNoDocumentOverflow(page)
  await dialog.getByRole('button', { name: '取消' }).click()
  await expect(dialog).toBeHidden()
  expect(await readSources(page)).toEqual(before)

  await picker.setInputFiles(file)
  await dialog.getByRole('button', { name: '确认导入' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText('成功导入 2 个视频源')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: '编辑 电影片库' })).toBeVisible()
  const imported = await readSources(page)
  expect(imported).toHaveLength(3)
  expect(imported[1]).toMatchObject({ id: 'series', url: api, detailUrl: api })
  expect(imported[2]).toMatchObject({
    id: 'film',
    apiConfig: { search: { path: '/catalog?ac=videolist&wd=' } },
  })
  await picker.setInputFiles(file)
  await expect(dialog.getByRole('button', { name: '确认导入' })).toBeDisabled()
  await expect(dialog).toContainText('可导入 0 个')
  expect(await readSources(page)).toEqual(imported)
})
