import express from 'express'
import cors from 'cors'
import { getProxyTimeoutMs, parseProxyError, handleProxyRequest } from './shared/proxy-core.js'
import {
  FileStorageAdapter,
  LoginRateLimiter,
  createPersistenceMiddleware,
} from './packages/persistence-core/dist/index.js'

const app = express()
const PORT = process.env.PROXY_PORT || 3001

// 服务端持久化（可选）：ADMIN_PASSWORD_HASH 与 SESSION_SECRET 均配置时启用。
// 挂在全局 cors 之前：/api 与前端同源，凭 Cookie 认证，不开放跨站读取。
// 状态文件落 <PERSISTENCE_DATA_DIR>/<userId>/state.json，与数据卷对应
const PERSISTENCE_DATA_DIR = process.env.PERSISTENCE_DATA_DIR || '/data/persistence'
const ADMIN_PASSWORD_HASH = process.env.ADMIN_PASSWORD_HASH || null
const SESSION_SECRET = process.env.SESSION_SECRET || null
if (ADMIN_PASSWORD_HASH && !SESSION_SECRET) {
  console.warn('ADMIN_PASSWORD_HASH 已配置但缺少 SESSION_SECRET，服务端持久化不启用')
}
if (!ADMIN_PASSWORD_HASH && SESSION_SECRET) {
  console.warn('SESSION_SECRET 已配置但缺少 ADMIN_PASSWORD_HASH，服务端持久化不启用')
}
app.use(
  '/api',
  createPersistenceMiddleware({
    storage: new FileStorageAdapter(PERSISTENCE_DATA_DIR),
    adminPasswordHash: ADMIN_PASSWORD_HASH,
    sessionSecret: SESSION_SECRET,
    rateLimiter: new LoginRateLimiter(),
  }),
)

app.use(cors({ origin: '*' }))

app.get('/proxy', async (req, res) => {
  try {
    const { url } = req.query
    if (!url) {
      return res.status(400).json({ error: 'URL parameter is required' })
    }

    const targetUrl = decodeURIComponent(url)
    const response = await handleProxyRequest(targetUrl)
    const text = await response.text()
    const contentType = response.headers.get('content-type') || 'application/json'

    res.setHeader('Content-Type', contentType)
    res.status(response.status).send(text)
  } catch (error) {
    const { message, cause } = parseProxyError(error)
    res.status(500).json({
      error: 'Proxy request failed',
      message,
      cause,
      timeoutMs: getProxyTimeoutMs(),
    })
  }
})

app.listen(PORT, () => console.log(`Proxy server on :${PORT}`))
