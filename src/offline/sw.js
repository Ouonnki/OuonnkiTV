/* global REVISION, OFFLINE_PAGE */
// 缓存的唯一内容是构建时生成的只读外壳。不写入任何网络响应。
const cacheName = 'ouonnki-tv-shell-v1-' + REVISION
const shellPath = '/__ouonnki_offline__.html'
const pages = new Set([
  '/',
  '/index.html',
  '/history',
  '/continue-watching',
  '/favorites',
  '/search',
  '/browse',
])

self.addEventListener('install', event => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName)
      await cache.put(
        shellPath,
        new Response(OFFLINE_PAGE, {
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
            'Content-Security-Policy':
              "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'",
          },
        }),
      )
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', event => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name !== cacheName && /^ouonnki-tv-shell-v1-[a-f0-9]{20}$/.test(name))
          await caches.delete(name)
      }
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET' || request.mode !== 'navigate') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin || !pages.has(url.pathname)) return
  if (request.headers.has('Range') || request.headers.has('Authorization')) return

  // 仅在连接失败时回退。服务端返回的登录跳转、拒绝访问和错误页面原样传递。
  event.respondWith(
    fetch(request, { cache: 'no-store' }).catch(async () => {
      const cache = await caches.open(cacheName)
      return (await cache.match(shellPath)) || Response.error()
    }),
  )
})
