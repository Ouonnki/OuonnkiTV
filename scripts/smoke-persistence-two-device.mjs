#!/usr/bin/env node
/**
 * Docker 服务端持久化全链路冒烟（openspec add-server-persistence 任务 9.3）。
 *
 * 用法（在仓库根目录运行）：
 *   node scripts/smoke-persistence-two-device.mjs unconfigured
 *   ADMIN_PASSWORD_HASH="$HASH" SESSION_SECRET="$SECRET" node scripts/smoke-persistence-two-device.mjs full
 *
 * unconfigured：无持久化环境变量容器 → /api/storage-status 本地模式 + 设置页显示「本地模式」。
 * full：配置容器 → 设备A登录上传收藏 → 设备B登录合并 → 重建容器数据保留 →
 *       设备A陈旧 revision 触发 409 自动合并 → 设备B刷新收敛 →
 *       设备A删除收藏（记录墓碑）→ 设备B刷新后不复活。
 * 脚本自管容器 persist-smoke（8081 端口）与卷 ouonnkitv-smoke-data，结束不清理，供人工复查。
 */
import assert from 'node:assert/strict'
import { execSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'

import { chromium, expect } from '@playwright/test'

const BASE = process.env.BASE_URL ?? 'http://localhost:8081'
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? 'ouonnki-e2e-123'
const IMAGE = 'ouonnkitv-persist-test:latest'
const CONTAINER = 'persist-smoke'
const VOLUME = 'ouonnkitv-smoke-data'
const ENV_FILE = '/tmp/ouonnkitv-smoke.env'
const phase = process.argv[2] ?? 'unconfigured'

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

function sh(cmd) {
  return execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
}

function startContainer({ configured }) {
  try {
    sh(`docker rm -f ${CONTAINER}`)
  } catch {
    // 容器不存在，忽略
  }
  const envArgs = configured ? `--env-file ${ENV_FILE} -v ${VOLUME}:/data` : ''
  sh(`docker run -d --name ${CONTAINER} -p 8081:80 ${envArgs} ${IMAGE}`)
}

async function waitForApi(timeoutMs = 30_000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(`${BASE}/api/storage-status`)
      if (response.ok) return await response.json()
    } catch {
      // 未就绪，继续等
    }
    await sleep(500)
  }
  throw new Error('storage-status 30s 未就绪')
}

/** CMS 收藏项（结构对齐 CmsFavoriteItem） */
function cmsFavorite(name) {
  return {
    id: `cms_${Buffer.from(`smoke-src::${name}`, 'utf8').toString('base64')}`,
    addedAt: 1_710_000_000_000,
    updatedAt: 1_710_000_000_000,
    sourceType: 'cms',
    watchStatus: 'not_watched',
    tags: [],
    media: { vodId: name, vodName: name, sourceCode: 'smoke-src', sourceName: 'smoke-src' },
  }
}

/** 预置设备本地收藏（zustand persist v2 结构） */
function seedFavorites(context, favorites) {
  void context.addInitScript(({ key, payload }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, payload)
  }, {
    key: 'ouonnki-tv-favorites-store',
    payload: JSON.stringify({ state: { favorites }, version: 2 }),
  })
}

/** 预置设备本地视频源（apiStore persist v6 结构） */
function seedVideoSources(context, sources, sourcesVersion) {
  void context.addInitScript(({ key, payload }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, payload)
  }, {
    key: 'ouonnki-tv-api-store',
    payload: JSON.stringify({ state: { videoAPIs: sources, adFilteringEnabled: true, sourcesVersion }, version: 6 }),
  })
}

/** 预置设备设置版本计数（settingStore persist v14；其余设置保持默认） */
function seedSettingsVersion(context, settingsVersion) {
  void context.addInitScript(({ key, payload }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, payload)
  }, {
    key: 'ouonnki-tv-setting-store',
    payload: JSON.stringify({ state: { settingsVersion }, version: 14 }),
  })
}

async function loginAndSynced(page) {
  await page.goto(`${BASE}/settings/profile`)
  const section = page.getByRole('region', { name: '数据同步' })
  await section.getByLabel('管理员密码').fill(ADMIN_PASSWORD)
  await section.getByRole('button', { name: '登录', exact: true }).click()
  await expect(section.getByText('已连接')).toBeVisible({ timeout: 15_000 })
  await expect(section.getByText('已同步', { exact: true })).toBeVisible({ timeout: 15_000 })
}

async function readLocalStorage(page, key) {
  return page.evaluate(storageKey => localStorage.getItem(storageKey), key)
}

async function main() {
  const browser = await chromium.launch()

  if (phase === 'unconfigured') {
    startContainer({ configured: false })
    const status = await waitForApi()
    assert.equal(status.configured, false, 'storage-status 应为未配置')
    const page = await browser.newPage()
    await page.goto(`${BASE}/settings/profile`)
    const section = page.getByRole('region', { name: '数据同步' })
    await expect(section.getByText('本地模式', { exact: true })).toBeVisible()
    await expect(section.getByText('登录以同步数据')).toHaveCount(0)
    console.log('PASS unconfigured：本地模式 UI 与 API 契约一致')
    await browser.close()
    return
  }

  if (phase !== 'full') throw new Error(`未知阶段：${phase}（应为 unconfigured 或 full）`)
  if (!process.env.ADMIN_PASSWORD_HASH || !process.env.SESSION_SECRET) {
    throw new Error('full 阶段需要 ADMIN_PASSWORD_HASH 与 SESSION_SECRET 环境变量')
  }
  // --env-file 按行原文读取，不经 shell 展开，$ 字符安全
  writeFileSync(ENV_FILE, `ADMIN_PASSWORD_HASH=${process.env.ADMIN_PASSWORD_HASH}\nSESSION_SECRET=${process.env.SESSION_SECRET}\n`)

  const favX = cmsFavorite('设备甲的收藏')
  const favY = cmsFavorite('设备乙的收藏')
  const srcA = { id: 'smoke-src-a', name: '设备甲的视频源', url: 'https://smoke.example/api.php/provide/vod', isEnabled: true }

  // 0. 本脚本专用测试卷每次全清，revision 断言才确定
  try {
    sh(`docker rm -f ${CONTAINER}`)
  } catch {
    // 容器不存在，忽略
  }
  try {
    sh(`docker volume rm ${VOLUME}`)
  } catch {
    // 卷不存在，忽略
  }

  // 1. 启动配置容器，设备 A 登录并上传收藏
  startContainer({ configured: true })
  const status = await waitForApi()
  assert.equal(status.configured, true, 'storage-status 应为已配置')

  const ctxA = await browser.newContext()
  seedFavorites(ctxA, [favX])
  seedVideoSources(ctxA, [srcA], 3)
  seedSettingsVersion(ctxA, 5)
  const pageA = await ctxA.newPage()
  await loginAndSynced(pageA)
  console.log('PASS 登录：设备 A 设置页登录成功且完成首次上传')

  // A 的第二标签页（记住 revision=1，后续制造陈旧冲突）
  const tabA = await ctxA.newPage()
  await tabA.goto(`${BASE}/search`)
  await sleep(1500)

  // 2. 设备 B 登录：服务端已有 A 的收藏，合并后上传 revision 2
  const ctxB = await browser.newContext()
  seedFavorites(ctxB, [favY])
  const pageB = await ctxB.newPage()
  await loginAndSynced(pageB)
  console.log('PASS 双设备：设备 B 登录并合并上传双方收藏')

  // 3. 卷内数据落盘断言（重建前）
  const stateBefore = JSON.parse(sh(`docker exec ${CONTAINER} cat /data/persistence/admin/state.json`))
  assert.ok(stateBefore.state.favorites.some(f => f.id === favX.id), '重建前 state.json 应含设备 A 收藏')
  assert.ok(stateBefore.state.favorites.some(f => f.id === favY.id), '重建前 state.json 应含设备 B 收藏')
  assert.ok(stateBefore.state.videoSources.some(s => s.id === srcA.id), '重建前 state.json 应含设备 A 视频源')
  assert.equal(stateBefore.state.settingsVersion, 5, `重建前 settingsVersion 应为 5，实际：${stateBefore.state.settingsVersion}`)
  assert.equal(stateBefore.state.revision, 2, `重建前 revision 应为 2，实际：${stateBefore.state.revision}`)

  // 4. 重建容器（销毁重建，同一卷），数据必须保留
  startContainer({ configured: true })
  await waitForApi()

  // 5. 设备 A 陈旧 revision（仍记 revision=1）：搜索触发上传 → 409 → 自动合并
  await tabA.getByPlaceholder('搜索电影、剧集...').fill('风暴测试')
  await tabA.keyboard.press('Enter')
  await sleep(4000) // 防抖 800ms + PUT 409 + GET 合并 + 重试 PUT

  const localFavA = await readLocalStorage(tabA, 'ouonnki-tv-favorites-store')
  assert.ok(localFavA.includes(favX.id) && localFavA.includes(favY.id), '设备 A 合并后应含双方收藏')
  const localSearchA = await readLocalStorage(tabA, 'ouonnki-tv-search-store')
  assert.ok(localSearchA.includes('风暴测试'), '设备 A 搜索历史应保留')

  const stateAfter = JSON.parse(sh(`docker exec ${CONTAINER} cat /data/persistence/admin/state.json`))
  assert.ok(stateAfter.state.favorites.some(f => f.id === favX.id) && stateAfter.state.favorites.some(f => f.id === favY.id), '重建后 state.json 应保留双方收藏')
  assert.ok(stateAfter.state.searchHistory.some(s => s.content === '风暴测试'), '重建后 state.json 应含设备 A 搜索历史')
  assert.equal(stateAfter.state.revision, 3, `冲突合并后 revision 应为 3，实际：${stateAfter.state.revision}`)
  console.log('PASS 重建+冲突：容器重建数据保留，陈旧 revision 409 自动合并成功')

  // 6. 设备 B 刷新：拉取 rev3 收敛（A 的搜索历史/视频源/设置出现在 B）
  await pageB.reload()
  await sleep(3000)
  const localFavB = await readLocalStorage(pageB, 'ouonnki-tv-favorites-store')
  assert.ok(localFavB.includes(favX.id) && localFavB.includes(favY.id), '设备 B 收敛后应含双方收藏')
  const localSearchB = await readLocalStorage(pageB, 'ouonnki-tv-search-store')
  assert.ok(localSearchB.includes('风暴测试'), '设备 B 应同步到设备 A 的搜索历史')
  const localApiB = await readLocalStorage(pageB, 'ouonnki-tv-api-store')
  assert.ok(localApiB.includes(srcA.id), '设备 B 应同步到设备 A 的视频源')
  const localSettingB = await readLocalStorage(pageB, 'ouonnki-tv-setting-store')
  assert.ok(localSettingB.includes('"settingsVersion":5'), '设备 B 应同步到设备 A 的设置版本')
  console.log('PASS 收敛：设备 B 刷新后与最新服务端状态一致（收藏/搜索/视频源/设置）')

  // 7. 墓碑场景：设备 A 在收藏页右键删除 favX → 记录墓碑 → 防抖上传
  // 页面加载的 startSyncSession 可能因合并次序差异先做一次对齐上传，revision 断言用相对值
  await tabA.goto(`${BASE}/favorites`)
  await sleep(1500)
  const revBeforeDelete = JSON.parse(sh(`docker exec ${CONTAINER} cat /data/persistence/admin/state.json`)).state.revision

  const favXCard = tabA.getByRole('link', { name: new RegExp(favX.media.vodName) })
  await favXCard.click({ button: 'right' })
  await tabA.getByRole('menuitem', { name: /删除收藏/ }).click()
  const deleteDialog = tabA.getByRole('alertdialog')
  await expect(deleteDialog).toBeVisible()
  await deleteDialog.getByRole('button', { name: '确认删除', exact: true }).click()
  await sleep(3000) // 防抖 800ms + PUT

  const localTombA = await readLocalStorage(tabA, 'ouonnki-tv-sync-tombstones')
  assert.ok(localTombA.includes(`fav:${favX.id}`), '设备 A 删除后本地应记录收藏墓碑')

  const stateDeleted = JSON.parse(sh(`docker exec ${CONTAINER} cat /data/persistence/admin/state.json`))
  assert.ok(!stateDeleted.state.favorites.some(f => f.id === favX.id), '删除后服务端 state.json 不应再含 favX')
  assert.ok(
    stateDeleted.state.tombstones.some(t => t.id === `fav:${favX.id}`),
    '服务端 state.json 应含 favX 墓碑',
  )
  assert.equal(stateDeleted.state.revision, revBeforeDelete + 1, `删除上传后 revision 应为 ${revBeforeDelete + 1}，实际：${stateDeleted.state.revision}`)
  console.log(`PASS 墓碑：设备 A 删除收藏上传，服务端记录墓碑（revision ${revBeforeDelete + 1}）`)

  // 8. 设备 B 刷新：拉取 rev4 合并，墓碑过滤掉 favX，不复活
  await pageB.reload()
  await sleep(3000)
  const localFavB2 = await readLocalStorage(pageB, 'ouonnki-tv-favorites-store')
  assert.ok(!localFavB2.includes(favX.id), '设备 B 收敛后 favX 不应复活')
  assert.ok(localFavB2.includes(favY.id), '设备 B 收敛后应保留未删除的 favY')
  const localTombB = await readLocalStorage(pageB, 'ouonnki-tv-sync-tombstones')
  assert.ok(localTombB.includes(`fav:${favX.id}`), '设备 B 应同步到 favX 墓碑')
  console.log('PASS 墓碑收敛：设备 B 刷新后被删收藏不复活，墓碑同步到位')

  console.log('FULL-PASS：Docker 全链路（登录→收藏→重建→保留→冲突合并→双设备收敛→删除墓碑）全部通过')
  await browser.close()
}

await main()
