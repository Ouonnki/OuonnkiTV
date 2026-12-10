/** Docker 冒烟：浏览器上下文走完整同步流程（login → PUT → GET）。仅手动验证用。 */
import { chromium } from '@playwright/test'

const base = process.argv[2] ?? 'http://localhost:3998'
const password = process.argv[3] ?? '{{SECRET_zuxmwt7l}}'

const browser = await chromium.launch()
const page = await browser.newPage()
await page.goto(base)

const login = await page.evaluate(async (pwd) => {
  const r = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: pwd }),
  })
  return { status: r.status, body: await r.json() }
}, password)
console.log('login:', login.status, JSON.stringify(login.body))

const put = await page.evaluate(async () => {
  const state = {
    schemaVersion: 1,
    revision: 0,
    updatedAt: new Date().toISOString(),
    favorites: [],
    viewingHistory: [],
    searchHistory: [{ id: 'q1', content: 'browser-test', createdAt: Date.now(), updatedAt: Date.now() }],
  }
  const r = await fetch('/api/sync', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'If-Match': '0' },
    body: JSON.stringify(state),
  })
  return { status: r.status, body: await r.json() }
})
console.log('put:', put.status, JSON.stringify(put.body))

const get = await page.evaluate(async () => {
  const r = await fetch('/api/sync')
  return { status: r.status, body: await r.json() }
})
console.log('get:', get.status, JSON.stringify(get.body).slice(0, 150))

await browser.close()
if (login.status !== 200 || put.status !== 200 || get.status !== 200) {
  process.exit(1)
}
