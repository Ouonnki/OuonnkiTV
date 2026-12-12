/**
 * 生产包离线冒烟。运行 pnpm build 后执行 node scripts/smoke-offline.mjs [构建目录] [截图目录]。
 * 本地 HTTP 服务只返回构建产物和模拟接口，不需要外部视频源或数据库。
 */
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, resolve } from 'node:path'
import { chromium, expect } from '@playwright/test'

const dist = resolve(process.argv[2] || 'dist')
const captures = process.argv[3]
if (captures) await mkdir(captures, { recursive: true })

const worker = await readFile(join(dist, 'sw.js'), 'utf8')
const sentinel = 'never-store-this-test-value'
const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
}
let mode = 'local'
let upgraded = false
let syncReads = 0
let guestChecks = 0
const server = createServer(async (request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname
  const send = (data, type = 'application/json', status = 200) => {
    response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' })
    response.end(typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data))
  }
  if (path === '/sw.js') {
    // 模拟下一版部署，验证旧外壳替换、刷新和其他缓存保留。
    const updated = worker.replace(
      /const REVISION = "[a-f0-9]{20}"/,
      'const REVISION = "1234567890abcdeffedc"',
    )
    return send(upgraded ? updated : worker, 'text/javascript')
  }
  if (path === '/runtime-config.js') {
    if (mode === 'missing') return send('', 'text/javascript', 503)
    const config = {
      OKI_INITIAL_CONFIG: '',
      OKI_INITIAL_VIDEO_SOURCES: '',
      OKI_TMDB_API_TOKEN: '',
      OKI_ACCESS_PASSWORD: mode === 'protected' ? sentinel : '',
      OKI_UPDATE_MANIFEST_URL: '',
      OKI_DISABLE_ANALYTICS: 'true',
    }
    return send('globalThis.__OKI_RUNTIME_CONFIG__ = ' + JSON.stringify(config), 'text/javascript')
  }
  if (path === '/api/storage-status') {
    if (mode === 'unknown') return send({}, 'application/json', 503)
    const configured = mode === 'guest' || mode === 'authenticated'
    return send({ configured, available: configured })
  }
  if (path === '/api/auth/session') {
    if (mode === 'guest') guestChecks++
    return send(
      mode === 'authenticated'
        ? { authenticated: true, user: { id: 'admin', role: 'admin' } }
        : { authenticated: false },
    )
  }
  if (path === '/api/sync') {
    if (request.method === 'PUT') return send({ revision: 1 })
    syncReads++
    return send({ empty: true, revision: 0 })
  }
  if (path === '/proxy' || path.startsWith('/api/') || path.endsWith('.m3u8'))
    return send({ sentinel })
  if (mode === 'denied' && path === '/history') return send('Forbidden', 'text/plain', 403)
  const file = path === '/' || !extname(path) ? 'index.html' : path.slice(1)
  if (!/^[\w./-]+$/.test(file) || file.includes('..')) return send({}, 'text/plain', 404)
  try {
    send(
      await readFile(join(dist, file)),
      contentTypes[extname(file)] || 'application/octet-stream',
    )
  } catch {
    send('', 'text/plain', 404)
  }
})

const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
})
try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const baseURL = 'http://127.0.0.1:' + server.address().port
  const context = await browser.newContext({ baseURL })
  const page = await context.newPage()
  const scope = () => page.evaluate(() => localStorage.getItem('ouonnki-tv-offline-scope:v1'))
  const cacheNames = () => page.evaluate(() => caches.keys())
  await page.goto('/history')
  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    .toBe(true)
  await expect.poll(scope).toBe('local')
  await page.evaluate(async marker => {
    const save = (key, state, version) =>
      localStorage.setItem(key, JSON.stringify({ state, version }))
    save(
      'ouonnki-tv-viewing-history',
      {
        viewingHistory: [
          {
            recordType: 'cms',
            sourceCode: 'test',
            sourceName: '本地',
            vodId: '17',
            title: '本机历史记录',
            episodeName: '第3集',
            episodeIndex: 2,
            playbackPosition: 45,
            duration: 60,
            timestamp: Date.now(),
            imageUrl: '',
          },
        ],
      },
      3,
    )
    save(
      'ouonnki-tv-favorites-store',
      {
        favorites: [
          {
            id: '17',
            sourceType: 'cms',
            watchStatus: 'watching',
            tags: [],
            addedAt: 1,
            updatedAt: 1,
            media: {
              vodName: '本机收藏 <b>片名</b>',
              vodId: '17',
              sourceCode: 'test',
              sourceName: '本地',
            },
          },
        ],
      },
      2,
    )
    await caches.open('unrelated-app-cache')
    for (const url of [
      '/runtime-config.js',
      '/api/auth/session',
      '/api/private',
      '/proxy?url=' + marker,
      '/video.m3u8',
    ]) {
      await fetch(url)
    }
  }, sentinel)
  const initialCaches = await cacheNames()
  const isShell = name => name.startsWith('ouonnki-tv-shell-v1-')
  assert.equal(initialCaches.filter(isShell).length, 1)

  await context.setOffline(true)
  const offline = await context.newPage()
  await offline.goto('/history')
  await expect(offline.getByText('本机历史记录', { exact: true })).toBeVisible()
  await expect(offline.getByText('第3集 · 75%')).toBeVisible()
  await offline.getByRole('link', { name: '收藏夹' }).click()
  await expect(offline.getByText('本机收藏 <b>片名</b>')).toBeVisible()
  for (const [name, width, colorScheme] of [
    ['desktop-light', 1440, 'light'],
    ['desktop-dark', 1440, 'dark'],
    ['mobile-430', 430, 'light'],
  ]) {
    await offline.setViewportSize({ width, height: 900 })
    await offline.emulateMedia({ colorScheme })
    await offline.reload()
    await expect(offline.getByText('本机收藏 <b>片名</b>')).toBeVisible()
    assert.equal(await offline.evaluate(() => document.documentElement.scrollWidth), width)
    if (captures) await offline.screenshot({ path: join(captures, name + '.png') })
  }
  await offline.close()
  await page.reload()
  await expect(page.getByText('本机历史记录')).toBeVisible()
  mode = 'guest'
  upgraded = true
  await context.setOffline(false)
  await expect(page.locator('#root')).toBeVisible()
  await expect.poll(() => guestChecks).toBeGreaterThan(0)
  await expect.poll(scope).toBe('local')
  await expect
    .poll(async () => (await cacheNames()).filter(isShell))
    .toEqual(['ouonnki-tv-shell-v1-1234567890abcdeffedc'])
  assert((await cacheNames()).includes('unrelated-app-cache'))
  await page.waitForLoadState('networkidle')
  await expect.poll(scope).toBe('local')
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByText('本机历史记录')).toBeVisible()
  mode = 'authenticated'
  await context.setOffline(false)
  await expect.poll(() => syncReads).toBeGreaterThan(0)
  await expect.poll(scope).toBe('private')
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByText(/请联网验证/)).toBeVisible()
  await expect(page.getByText('本机历史记录')).toHaveCount(0)
  await context.setOffline(false)
  await expect(page.locator('#root')).toBeVisible()
  const entries = await page.evaluate(async () => {
    const names = await caches.keys()
    const data = []
    for (const name of names) {
      const cache = await caches.open(name)
      for (const request of await cache.keys())
        data.push([request.url, await (await cache.match(request)).text()])
    }
    return data
  })
  assert.deepEqual(
    entries.map(([url]) => new URL(url).pathname),
    ['/__ouonnki_offline__.html'],
  )
  for (const sensitive of [sentinel, '本机历史记录', '本机收藏 <b>', 'OKI_ACCESS_PASSWORD']) {
    assert(!entries[0][1].includes(sensitive))
  }
  mode = 'guest'
  await page.evaluate(() => {
    localStorage.setItem('ouonnki-tv-active-account', 'guest')
    localStorage.setItem(
      'oki:guest:ouonnki-tv-viewing-history',
      JSON.stringify({
        version: 3,
        state: {
          viewingHistory: [
            {
              title: '退出后的访客记录',
              sourceCode: 'local',
              vodId: '33',
              recordType: 'cms',
              episodeIndex: 0,
              timestamp: Date.now(),
              duration: 100,
              playbackPosition: 10,
            },
          ],
        },
      }),
    )
  })
  await page.reload()
  await expect.poll(scope).toBe('guest')
  await context.setOffline(true)
  await page.goto('/history')
  await expect(page.getByText('退出后的访客记录')).toBeVisible()
  await expect(page.getByText('本机历史记录')).toHaveCount(0)
  await page.evaluate(() => localStorage.setItem('ouonnki-tv-active-account', 'm_sample'))
  await page.reload()
  await expect(page.getByText(/请联网验证/)).toBeVisible()
  await expect(page.getByText('退出后的访客记录')).toHaveCount(0)
  await context.close()
  for (const protection of ['protected', 'unknown', 'missing']) {
    mode = 'local'
    const restricted = await browser.newContext({ baseURL })
    const tab = await restricted.newPage()
    await tab.goto('/history')
    await expect
      .poll(() => tab.evaluate(() => Boolean(navigator.serviceWorker.controller)))
      .toBe(true)
    await expect
      .poll(() => tab.evaluate(() => localStorage.getItem('ouonnki-tv-offline-scope:v1')))
      .toBe('local')
    mode = protection
    await tab.reload()
    await expect
      .poll(() => tab.evaluate(() => localStorage.getItem('ouonnki-tv-offline-scope:v1')))
      .toBeNull()
    if (mode === 'missing') await expect(tab.getByText('无法读取站点配置')).toBeVisible()
    await restricted.setOffline(true)
    await tab.reload()
    await expect(tab.getByText(/请联网验证/)).toBeVisible()
    await expect(tab.getByRole('link', { name: '收藏夹' })).toHaveCount(0)
    mode = 'denied'
    await restricted.setOffline(false)
    await expect(tab.getByText('Forbidden')).toBeVisible()
    await restricted.close()
  }
  console.log('离线启动、访客记录、恢复同步、更新、缓存范围和访问限制通过')
} finally {
  await browser.close()
  server.close()
}
