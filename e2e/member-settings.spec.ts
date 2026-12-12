import { expect, test, type Page } from '@playwright/test'
import { expectNoDocumentOverflow } from './helpers'

const admin = { role: 'admin', id: 'admin' }
const available = { id: 'one', name: '已同步可用源' }
const sample = {
  role: 'member',
  id: 'm_existing',
  username: '原成员',
  sourceIds: ['one'],
  blockedKeywords: [] as string[],
}

async function prepare(page: Page, loggedIn = true) {
  let revision = 1
  const members = [sample]
  const writes: Record<string, unknown>[] = []
  await page.route('**/api/storage-status', route =>
    route.fulfill({
      json: { mode: 'server', configured: true, available: true, driver: 'file' },
    }),
  )
  await page.route('**/api/auth/session', route =>
    route.fulfill({
      json: loggedIn ? { authenticated: true, user: admin } : { authenticated: false },
    }),
  )
  await page.route('**/api/sync', route =>
    route.fulfill({
      json:
        route.request().method() === 'GET'
          ? { empty: true, schemaVersion: 1, revision: 0 }
          : { revision: 1, updatedAt: new Date().toISOString() },
    }),
  )
  await page.route('**/api/auth/members', route => {
    const req = route.request()
    expect(req.headers()['x-oki-user']).toBe('admin')
    if (req.method() === 'POST') {
      expect(req.headers()['if-match']).toBe(String(revision))
      const change = req.postDataJSON()
      writes.push(change)
      const updated = {
        ...sample,
        username: change.username,
        sourceIds: change.sourceIds,
        blockedKeywords: change.blockedKeywords,
      }
      if (change.action === 'create') members.push({ ...updated, id: 'm_new' })
      else {
        const index = members.findIndex(member => member.id === change.id)
        expect(index).toBeGreaterThanOrEqual(0)
        if (change.action === 'update') members[index] = { ...updated, id: change.id }
        else members.splice(index, 1)
      }
      revision++
    }
    return route.fulfill({ json: { revision, members, sources: [available] } })
  })
  await page.goto('/settings/profile')
  return { writes }
}

test('管理员分配来源与关键词，编辑时可留空密码，删除需确认', async ({ page }, info) => {
  const mobile = info.project.name === 'mobile'
  if (mobile) await page.setViewportSize({ width: 430, height: 890 })
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  const { writes } = await prepare(page)
  const section = page.getByRole('region', { name: '家庭成员' })
  await expect(section.getByText('原成员')).toBeVisible()
  await section.getByRole('button', { name: '添加成员' }).click()
  const create = page.getByRole('dialog', { name: '添加成员' })
  await create.getByLabel('成员账号').fill('新成员')
  await create.getByLabel('成员密码').fill('fixture-password')
  await expect(create.getByRole('checkbox')).toHaveCount(1)
  await create.getByRole('checkbox', { name: available.name }).click()
  await create.getByLabel('内容屏蔽词').fill('关键词甲，关键词乙\n关键词甲')
  await expectNoDocumentOverflow(page)
  await page.screenshot({ path: info.outputPath('create.png'), animations: 'disabled' })
  await create.getByRole('button', { name: '保存成员' }).click()
  await expect(section.getByText('新成员', { exact: true })).toBeVisible()
  expect(writes[0]).toMatchObject({
    action: 'create',
    username: '新成员',
    sourceIds: ['one'],
    blockedKeywords: ['关键词甲', '关键词乙'],
  })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await section.getByRole('button', { name: '编辑成员 新成员' }).click()
  const edit = page.getByRole('dialog', { name: '编辑成员' })
  await expect(edit.getByLabel('新密码')).toHaveValue('')
  await expect(edit.getByLabel('内容屏蔽词')).toHaveValue('关键词甲，关键词乙')
  await edit.getByRole('checkbox', { name: available.name }).click()
  await page.screenshot({ path: info.outputPath('edit.png'), animations: 'disabled' })
  await edit.getByRole('button', { name: '保存成员' }).click()
  await expect(section.getByText('0 个可用源 · 2 个屏蔽词')).toBeVisible()
  expect(writes[1]).toMatchObject({ action: 'update', id: 'm_new', sourceIds: [] })
  expect(writes[1]).not.toHaveProperty('password')
  const remove = section.getByRole('button', { name: '删除成员 新成员' })
  await remove.click()
  const confirm = page.getByRole('alertdialog')
  await confirm.getByRole('button', { name: '取消' }).click()
  expect(writes).toHaveLength(2)
  await remove.click()
  await confirm.getByRole('button', { name: '确认删除成员' }).click()
  await expect(section.getByText('新成员', { exact: true })).toHaveCount(0)
  await expect(section.getByText('原成员')).toBeVisible()
  expect(writes[2]).toEqual({ action: 'delete', id: 'm_new' })
  await expectNoDocumentOverflow(page)
})

test('未登录时不显示成员管理', async ({ page }) => {
  const { writes } = await prepare(page, false)
  await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: '家庭成员' })).toHaveCount(0)
  expect(writes).toHaveLength(0)
})
