import { expect, test } from '@playwright/test'

const subscriptionUrl = 'http://localhost:9999/sources.json'

test('添加订阅时通过代理拉取远程源列表', async ({ page }) => {
  await page.goto('/settings/system')
  const proxySwitch = page.getByLabel('启用请求代理')
  await expect(proxySwitch).toBeVisible()
  if ((await proxySwitch.getAttribute('aria-checked')) === 'false') {
    await proxySwitch.click()
  }
  await expect(proxySwitch).toHaveAttribute('aria-checked', 'true')

  const proxyRequests: string[] = []
  let directRequests = 0

  await page.route(/\/sources\.json(?:\?.*)?$/, route => {
    directRequests++
    return route.abort()
  })
  await page.route(/\/proxy\?url=/, async route => {
    proxyRequests.push(route.request().url())
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: {
        'access-control-allow-origin': '*',
      },
      body: JSON.stringify([
        {
          name: 'e2e-src',
          url: 'http://localhost:9999/vod',
        },
      ]),
    })
  })

  await page.goto('/settings/source')
  await page.getByRole('button', { name: '添加订阅', exact: true }).click()

  const dialog = page.getByRole('dialog', { name: '添加视频源订阅' })
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('订阅 URL').fill(subscriptionUrl)
  await dialog.getByLabel(/订阅名称/).fill('e2e-sub')
  await dialog.getByRole('button', { name: '订阅', exact: true }).click()
  await expect(dialog).toBeHidden()

  await expect.poll(() => proxyRequests.length).toBe(1)
  const proxyUrl = new URL(proxyRequests[0])
  expect(proxyUrl.pathname).toBe('/proxy')
  expect(proxyUrl.searchParams.get('url')).toBe(subscriptionUrl)
  expect(directRequests).toBe(0)
  await expect(page.getByText('e2e-sub', { exact: true })).toBeVisible()
  await expect(page.getByText('e2e-src', { exact: true })).toBeVisible()

  await page.setViewportSize({ width: 390, height: 844 })
  const subscription = page.locator('#source-subscriptions details').filter({ hasText: 'e2e-sub' })
  await subscription.locator('summary').click()
  const interval = subscription.getByRole('combobox', { name: 'e2e-sub 自动刷新间隔' })
  await interval.click()
  await page.getByRole('option', { name: '不自动刷新' }).click()
  await expect(interval).toHaveText('不自动刷新')
  await page.reload()
  await expect(subscription.locator('summary')).toContainText('不自动刷新')
})
