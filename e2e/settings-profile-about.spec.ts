import { expect, test } from '@playwright/test'
import { addVideoSource, SOURCE_BASE } from './helpers'

test.use({ permissions: ['clipboard-write', 'clipboard-read'] })

test('个人配置：导出文本与从文本导入恢复', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  // 先准备一个源，导出的配置里应包含它
  await page.goto('/settings/source')
  await addVideoSource(page, '配置导出源', SOURCE_BASE)

  await page.goto('/settings/profile')
  await page.getByRole('button', { name: '复制文本', exact: true }).click()
  await expect(page.getByText('配置已复制到剪贴板')).toBeVisible()

  const clipboard = await page.evaluate(() => navigator.clipboard.readText())
  expect(clipboard).toContain('配置导出源')

  // 删除源后从文本导入恢复
  await page.goto('/settings/source')
  await page.getByRole('button', { name: '编辑 配置导出源' }).click()
  const editDialog = page.getByRole('dialog', { name: '编辑视频源' })
  await editDialog.getByRole('button', { name: '删除', exact: true }).click()
  await page.getByRole('button', { name: '确定删除' }).click()
  await expect(page.getByText('配置导出源')).toHaveCount(0)

  await page.goto('/settings/profile')
  await page.getByRole('button', { name: '文本', exact: true }).click()
  const textDialog = page.getByRole('dialog', { name: '从文本导入个人配置' })
  await textDialog.getByLabel('JSON 内容').fill(clipboard)
  await textDialog.getByRole('button', { name: '导入配置', exact: true }).click()
  await expect(textDialog).toBeHidden()
  const preview = page.getByRole('dialog', { name: '预览导入' })
  await expect(preview).toContainText('新增 1')
  await preview.getByRole('button', { name: '确认合并' }).click()
  await expect(page.getByText('配置导入成功')).toBeVisible()

  await page.goto('/settings/source')
  await expect(page.getByText('配置导出源', { exact: true }).first()).toBeVisible()
})

test('个人配置：恢复默认配置需确认且清空视频源', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.goto('/settings/source')
  await addVideoSource(page, '将被重置的源', SOURCE_BASE)

  await page.goto('/settings/profile')
  await page.getByRole('button', { name: '恢复默认配置', exact: true }).click()
  const confirmDialog = page.getByRole('alertdialog')
  await expect(confirmDialog).toBeVisible()
  await confirmDialog.getByRole('button', { name: '确认恢复', exact: true }).click()

  await page.goto('/settings/source')
  await expect(page.getByText('将被重置的源')).toHaveCount(0)
})

test('关于页：展示项目信息与版本', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.goto('/settings/about')

  const info = page.getByRole('region', { name: '项目信息' })
  await expect(info).toBeVisible()
  await expect(page.getByText(/v\d+\.\d+\.\d+/).first()).toBeVisible()
  const homepage = page.getByRole('link', { name: /项目主页/ })
  await expect(homepage).toHaveAttribute('href', 'https://watch.ouonnki.com')
  await expect(homepage).toHaveAttribute('target', '_blank')
})
