import { expect, test } from '@playwright/test'
import { addVideoSource, disableProxy, SOURCE_BASE } from './helpers'

test.use({ permissions: ['clipboard-write', 'clipboard-read'] })

test('视频源：添加→编辑改名→删除闭环', async ({ page }) => {
  await page.goto('/settings/source')
  await addVideoSource(page, 'e2e 管理源', SOURCE_BASE)
  const register = page.getByRole('region', { name: '视频源列表' })
  await expect(register.getByText('e2e 管理源', { exact: true }).first()).toBeVisible()

  // 编辑改名
  await page.getByRole('button', { name: '编辑 e2e 管理源' }).click()
  const editDialog = page.getByRole('dialog', { name: '编辑视频源' })
  await expect(editDialog).toBeVisible()
  await editDialog.getByLabel('视频源名称').fill('e2e 改名源')
  await editDialog.getByRole('button', { name: '保存', exact: true }).click()
  await expect(editDialog).toBeHidden()
  await expect(register.getByText('e2e 改名源', { exact: true }).first()).toBeVisible()

  // 删除（编辑弹窗内 删除 → 确定删除）
  await page.getByRole('button', { name: '编辑 e2e 改名源' }).click()
  await editDialog.getByRole('button', { name: '删除', exact: true }).click()
  await page.getByRole('button', { name: '确定删除' }).click()
  await expect(register.getByText('e2e 改名源')).toHaveCount(0)
})

test('视频源：启停开关、全部启停与状态持久', async ({ page }) => {
  await page.goto('/settings/source')
  await addVideoSource(page, '源甲', SOURCE_BASE)
  await addVideoSource(page, '源乙', SOURCE_BASE)

  const toggleA = page.getByRole('switch', { name: '启用 源甲' })
  const toggleB = page.getByRole('switch', { name: '启用 源乙' })
  await expect(toggleA).toHaveAttribute('aria-checked', 'true')

  // 单源停用并持久化
  await toggleA.click()
  await expect(toggleA).toHaveAttribute('aria-checked', 'false')
  await page.reload()
  await expect(toggleA).toHaveAttribute('aria-checked', 'false')
  await expect(toggleB).toHaveAttribute('aria-checked', 'true')

  // 全部启用
  await page.getByRole('button', { name: '全部启用', exact: true }).click()
  await expect(toggleA).toHaveAttribute('aria-checked', 'true')
  await expect(toggleB).toHaveAttribute('aria-checked', 'true')

  // 全部停用并持久化
  await page.getByRole('button', { name: '全部停用', exact: true }).click()
  await expect(toggleA).toHaveAttribute('aria-checked', 'false')
  await expect(toggleB).toHaveAttribute('aria-checked', 'false')
  await page.reload()
  await expect(toggleA).toHaveAttribute('aria-checked', 'false')
  await expect(toggleB).toHaveAttribute('aria-checked', 'false')
})

test('视频源：从 URL 导入与从文本导入', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  // 远程 JSON 拉取默认走请求代理，先关闭让直连 mock 生效
  await disableProxy(page)
  await page.route('**/remote-sources.json*', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify([{ name: 'URL 导入源', url: SOURCE_BASE }]),
    })
  })

  await page.goto('/settings/source')

  // 导入菜单：导入 / 导出 → 导入视频源（子菜单）→ 从URL导入
  await page.getByRole('button', { name: '导入 / 导出' }).click()
  await page.getByRole('menuitem', { name: '导入视频源' }).hover()
  await page.getByRole('menuitem', { name: '从URL导入' }).click()
  const urlDialog = page.getByRole('dialog', { name: '从 URL 导入视频源' })
  await urlDialog.getByLabel('URL 地址').fill('https://e2e.example/remote-sources.json')
  await urlDialog.getByRole('button', { name: '预览导入', exact: true }).click()
  await expect(urlDialog.getByText('可导入 1 个')).toBeVisible()
  await urlDialog.getByRole('button', { name: '确认导入', exact: true }).click()
  await expect(urlDialog).toBeHidden()
  await expect(page.getByText('成功导入 1 个视频源')).toBeVisible()
  await expect(page.getByText('URL 导入源', { exact: true }).first()).toBeVisible()

  // 从文本导入视频源
  await page.getByRole('button', { name: '导入 / 导出' }).click()
  await page.getByRole('menuitem', { name: '导入视频源' }).hover()
  await page.getByRole('menuitem', { name: '从文本导入' }).click()
  const textDialog = page.getByRole('dialog', { name: '从文本导入视频源' })
  await textDialog
    .getByLabel('JSON 内容')
    .fill(JSON.stringify([{ name: '文本导入源', url: SOURCE_BASE }]))
  await textDialog.getByRole('button', { name: '预览导入', exact: true }).click()
  await expect(textDialog.getByText('可导入 1 个')).toBeVisible()
  await textDialog.getByRole('button', { name: '确认导入', exact: true }).click()
  await expect(textDialog).toBeHidden()
  await expect(page.getByText('文本导入源', { exact: true }).first()).toBeVisible()
})

test('视频源：导出为文本并回读导入', async ({ page }) => {
  await page.goto('/settings/source')
  await addVideoSource(page, '导出测试源', SOURCE_BASE)

  await page.getByRole('button', { name: '导入 / 导出' }).click()
  await page.getByRole('menuitem', { name: '导出视频源' }).hover()
  await page.getByRole('menuitem', { name: '导出为文本' }).click()
  await expect(page.getByText('已复制到剪贴板')).toBeVisible()

  const clipboard = await page.evaluate(() => navigator.clipboard.readText())
  const exported = JSON.parse(clipboard) as { name: string; url: string }[]
  expect(Array.isArray(exported)).toBe(true)
  expect(exported.some(item => item.name === '导出测试源')).toBe(true)
})
