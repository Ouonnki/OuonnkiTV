import { expect, test, type Page } from '@playwright/test'
import { cmsVod, expectNoDocumentOverflow, mockCmsApi, seedLocalStorage } from './helpers'

async function prepareSuggestions(page: Page, extraHistory = 0) {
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
        ...Array.from({ length: extraHistory }, (_, i) => ({
          id: String(i + 3), content: `历史词 ${i + 3}`, createdAt: 0, updatedAt: 0,
        })),
      ],
    },
  })
  return mockCmsApi(page, params =>
    params.has('wd') ? [cmsVod({ vod_id: 'film', vod_name: '远山的月光' })] : [],
  )
}

test('鼠标经过联想再离开，回车仍提交输入词', async ({ page }) => {
  await prepareSuggestions(page)
  await page.goto('/search?mode=direct')
  const input = page.getByRole('combobox', { name: '搜索电影或剧集' })
  await input.fill('夏')
  await page.getByRole('option', { name: '搜索建议 初夏的风' }).hover()
  await page.mouse.move(4, 4)
  await input.press('Enter')
  await expect.poll(() => new URL(page.url()).searchParams.get('q')).toBe('夏')
})

test('重新展开历史时先定位末项，手动滚出视口后不能盲删', async ({ page }) => {
  await prepareSuggestions(page, 10)
  await page.goto('/favorites')
  if (test.info().project.name === 'mobile') {
    await page.getByRole('button', { name: '打开搜索' }).click()
  }
  const input = page.getByRole('combobox', { name: '搜索', exact: true })
  await input.click()
  const last = page.getByRole('option', { name: '历史词 12' })
  await expect(last).toHaveCount(1)
  await input.press('Escape')
  await expect(last).toHaveCount(0)
  await input.press('ArrowUp')
  await expect(last).toHaveAttribute('aria-selected', 'true')
  await expect(last).toBeInViewport({ ratio: 0.95 })
  await last.evaluate(el => { el.closest('[data-slot="scroll-area-viewport"]')!.scrollTop = 0 })
  await expect(last).not.toBeInViewport()
  await input.press('Delete')
  await expect(last).toBeInViewport({ ratio: 0.95 })
  await input.press('Delete')
  await expect(last).toHaveCount(0)
  await expect(input).toBeFocused()
})

test('直连联想：搜索中心默认仅匹配历史，选择后才开始聚合搜索', async ({ page }) => {
  const requests = await prepareSuggestions(page)
  await page.goto('/search?mode=direct')
  const input = page.getByPlaceholder('搜索电影、剧集...')
  await input.fill('夏')
  const suggestion = page.getByRole('option', { name: '搜索建议 初夏的风' })
  await expect(suggestion).toBeVisible()
  await expect(page.getByText('最近搜索', { exact: true })).toBeHidden()
  await expect(page.getByRole('option', { name: '搜索建议 冬日来信' })).toHaveCount(0)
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
  const input = page.getByRole('combobox', { name: '搜索', exact: true })
  await input.fill('远山')
  const suggestion = page.getByRole('option', { name: '搜索建议 远山的月光' })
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

test('搜索中心历史：方向键高亮后按 Delete 键删除，焦点保持在输入框', async ({ page }) => {
  await prepareSuggestions(page)
  // 历史下拉仅在 TMDB 模式可用（直连模式由页面历史胶囊代替），联网路由全部兜底
  await page.route('**api.themoviedb.org/**', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ page: 1, total_pages: 0, total_results: 0, results: [] }),
    }),
  )
  await page.goto('/settings/system')
  await page.getByPlaceholder('输入 TMDB API Token').fill('e2e-token')
  const tmdbSwitch = page.getByRole('switch', { name: 'TMDB 智能模式' })
  await tmdbSwitch.click()
  await expect(tmdbSwitch).toHaveAttribute('aria-checked', 'true')

  await page.goto('/search')
  const input = page.getByPlaceholder('搜索电影、剧集...')
  await input.click()
  const firstItem = page.getByRole('option', { name: '初夏的风' })
  await expect(firstItem).toBeVisible()
  await input.press('ArrowDown')
  await expect(firstItem).toHaveAttribute('aria-selected', 'true')
  await input.press('Delete')
  await expect(firstItem).toHaveCount(0)
  await expect(page.getByRole('option', { name: '冬日来信' })).toBeVisible()
  await expect(input).toBeFocused()
  await page.reload()
  await input.click()
  await expect(page.getByRole('option', { name: '初夏的风' })).toHaveCount(0)
  await expectNoDocumentOverflow(page)
})

test('顶栏搜索：上下键高亮历史，Delete 键删除，焦点保持在输入框', async ({ page }) => {
  await prepareSuggestions(page)
  await page.goto('/favorites')
  if (test.info().project.name === 'mobile') {
    await page.getByRole('button', { name: '打开搜索' }).click()
  }
  const input = page.getByRole('combobox', { name: '搜索', exact: true })
  await input.click()
  const firstItem = page.getByRole('option', { name: '初夏的风' })
  await expect(firstItem).toBeVisible()
  await input.press('ArrowDown')
  await expect(firstItem).toHaveAttribute('aria-selected', 'true')
  await input.press('Delete')
  await expect(firstItem).toHaveCount(0)
  await expect(page.getByRole('option', { name: '冬日来信' })).toBeVisible()
  await expect(input).toBeFocused()
  await expectNoDocumentOverflow(page)
})
