import { expect, test, type Page } from '@playwright/test'
import { cmsVod, expectNoDocumentOverflow, mockCmsApi, seedLocalStorage } from './helpers'

async function prepareSuggestions(page: Page) {
  await page.addInitScript(() => {
    Object.assign(globalThis, {
      __OKI_RUNTIME_CONFIG__: {
        OKI_TMDB_API_TOKEN: '',
        OKI_INITIAL_CONFIG: JSON.stringify({ settings: { network: { isProxyEnabled: false } } }),
        OKI_INITIAL_VIDEO_SOURCES: '',
        OKI_UPDATE_MANIFEST_URL: '',
        OKI_DISABLE_ANALYTICS: 'true',
      },
    })
  })
  await seedLocalStorage(page, 'ouonnki-tv-api-store', {
    version: 6,
    state: {
      videoAPIs: ['甲源', '乙源', '停用源'].map((name, i) => ({
        id: `source-${i}`,
        name,
        url: `https://source-${i}.example/api.php/provide/vod`,
        isEnabled: i !== 2,
        retry: 0,
      })),
    },
  })
  await seedLocalStorage(page, 'ouonnki-tv-search-store', {
    version: 0,
    state: {
      searchHistory: [
        { id: '1', content: '初夏的风', createdAt: 1, updatedAt: 1 },
        { id: '2', content: '冬日来信', createdAt: 0, updatedAt: 0 },
      ],
    },
  })
  return mockCmsApi(page, params =>
    params.has('wd') ? [cmsVod({ vod_id: 'film', vod_name: '远山的月光' })] : [],
  )
}

test('直连联想：搜索中心默认仅匹配历史，选择后才开始聚合搜索', async ({ page }) => {
  const requests = await prepareSuggestions(page)
  await page.goto('/search?mode=direct')
  const input = page.getByPlaceholder('搜索电影、剧集...')
  await input.fill('夏')
  const suggestion = page.getByRole('button', { name: '搜索建议 初夏的风' })
  await expect(suggestion).toBeVisible()
  await expect(page.getByText('最近搜索', { exact: true })).toBeHidden()
  await expect(page.getByRole('button', { name: '搜索建议 冬日来信' })).toHaveCount(0)
  await expectNoDocumentOverflow(page)
  expect(requests).toHaveLength(0)
  await suggestion.click()
  await expect(input).toHaveValue('初夏的风')
  await expect.poll(() => requests.length).toBe(2)
  expect(requests.every(url => new URL(url).searchParams.get('wd') === '初夏的风')).toBe(true)
})

test('直连联想：系统设置只列启用源，导航栏仅向所选源请求，清空后关闭', async ({ page }) => {
  const requests = await prepareSuggestions(page)
  await page.goto('/settings/system')
  const picker = page.getByRole('combobox', { name: '直连搜索联想' })
  await expect(picker).toContainText('仅本地历史')
  await picker.click()
  await expect(page.getByRole('option', { name: '停用源' })).toHaveCount(0)
  await page.getByRole('option', { name: '乙源' }).click()
  await page.reload()
  await expect(picker).toContainText('乙源')
  await expectNoDocumentOverflow(page)
  await page.goto('/favorites')
  if (test.info().project.name === 'mobile') {
    await page.getByRole('button', { name: '打开搜索' }).click()
  }
  const input = page.getByRole('textbox')
  await input.fill('远山')
  const suggestion = page.getByRole('button', { name: '搜索建议 远山的月光' })
  await expect(suggestion).toBeVisible()
  await expect(suggestion).toContainText('乙源')
  await expectNoDocumentOverflow(page)
  expect(requests).toHaveLength(1)
  expect(new URL(requests[0]).hostname).toBe('source-1.example')
  expect(new URL(requests[0]).searchParams.get('wd')).toBe('远山')
  await input.fill('')
  await expect(suggestion).toBeHidden()
  expect(requests).toHaveLength(1)
})
