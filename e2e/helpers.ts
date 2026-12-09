import { expect, type Page } from '@playwright/test'

/** 默认 CMS 源基址（配 cms-core 默认 search/detail 路径 /api.php/provide/vod） */
export const SOURCE_BASE = 'https://e2e.example/api.php/provide/vod'

export async function expectNoDocumentOverflow(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    )
    .toBe(0)
}

/**
 * addInitScript 在每次 reload 时都会重跑，若无条件写入会把应用持久化的新状态覆盖回种子数据。
 * 只在 localStorage 尚无该 key 时写入。
 */
export async function seedLocalStorage(page: Page, key: string, value: unknown) {
  await page.addInitScript(
    ({ key, payload }: { key: string; payload: string }) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, payload)
    },
    { key, payload: JSON.stringify(value) },
  )
}

/** 请求代理默认开启，CMS 请求会经 /proxy?url= 转发，直连 mock 匹配不到；通过 UI 关闭 */
export async function disableProxy(page: Page) {
  await page.goto('/settings/system')
  const proxySwitch = page.getByRole('switch', { name: '启用请求代理' })
  await expect(proxySwitch).toBeVisible()
  if ((await proxySwitch.getAttribute('aria-checked')) === 'true') {
    await proxySwitch.click()
  }
  await expect(proxySwitch).toHaveAttribute('aria-checked', 'false')
}

/** 通过设置页 UI 添加视频源（需先在 /settings/source） */
export async function addVideoSource(page: Page, name: string, url: string) {
  await page.getByRole('button', { name: '添加视频源', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '添加视频源' })
  await dialog.getByLabel('视频源名称').fill(name)
  await dialog.getByLabel('视频源 URL', { exact: true }).fill(url)
  await dialog.getByRole('button', { name: '保存', exact: true }).click()
  await expect(dialog).toBeHidden()
}

export interface CmsVod {
  vod_id: string
  vod_name: string
  vod_pic?: string
  vod_year?: string
  type_name?: string
  vod_play_url?: string
  vod_play_from?: string
}

/** mock CMS 接口（search: wd=xx；detail: ids=123；list: ac=videolist 无 wd/ids） */
export async function mockCmsApi(
  page: Page,
  list: (params: URLSearchParams) => CmsVod[],
) {
  const requests: string[] = []
  await page.route('**/api.php/provide/vod*', async route => {
    requests.push(route.request().url())
    const url = new URL(route.request().url())
    const items = list(url.searchParams)
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({
        list: items,
        page: 1,
        pagecount: 1,
        total: items.length,
      }),
    })
  })
  return requests
}

export function cmsVod(partial: Partial<CmsVod> & { vod_id: string; vod_name: string }): CmsVod {
  return {
    vod_pic: '',
    vod_year: '2026',
    type_name: '电影',
    vod_play_url: '',
    vod_play_from: '',
    ...partial,
  }
}

/** 关代理 → 添加源 → 跳转搜索页（direct 模式） */
export async function prepareDirectSearch(page: Page, sourceName = 'e2e 搜索源') {
  await disableProxy(page)
  await page.goto('/settings/source')
  await addVideoSource(page, sourceName, SOURCE_BASE)
  await page.goto('/search?mode=direct')
  const input = page.getByPlaceholder('搜索电影、剧集...')
  await expect(input).toBeVisible()
  return input
}
