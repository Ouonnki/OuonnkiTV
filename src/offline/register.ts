import { getPublicEnv, hasRuntimeConfig } from '@/shared/config/runtimeEnv'
import { ACCOUNT_POINTER, signedOutLocally } from '@/shared/lib/household'
import { initSync, resumeSyncOnReconnect } from '@/shared/sync/syncClient'
import { useSyncStore } from '@/shared/sync/syncStore'

/** 只授权无口令的本机访客命名空间。登录同步后本地记录含账号数据，不再向访客展示。 */
const OFFLINE_SCOPE = 'ouonnki-tv-offline-scope:v1'

function setScope(scope: 'local' | 'private' | 'unknown') {
  try {
    if (scope === 'unknown') {
      localStorage.removeItem(OFFLINE_SCOPE)
    } else if (scope === 'private') {
      localStorage.setItem(OFFLINE_SCOPE, 'private')
    } else {
      const pointer = localStorage.getItem(ACCOUNT_POINTER)
      // 异步校验期间其他标签页可能已更换身份。
      if (pointer === (signedOutLocally ? 'guest' : null)) {
        localStorage.setItem(OFFLINE_SCOPE, signedOutLocally ? 'guest' : 'local')
      }
    }
  } catch {
    // 浏览器禁用站点存储时不依赖离线功能。
  }
}

export function startOfflineShell(): boolean {
  setScope('unknown')
  // Docker 的访问口令来自独立脚本。缺失时不能回落到空配置。
  if (!hasRuntimeConfig()) return false

  const protectedSite = Boolean(getPublicEnv('OKI_ACCESS_PASSWORD')?.trim())
  let initializing = false
  const check = async () => {
    if (initializing) return
    initializing = true
    try {
      const result = await initSync()
      // 断网切换页面时，旧标签页的重连也可能失败。仅本次启动清除旧标记，
      // 重连失败不能撤销同一站点已确认的访客离线访问。
      if (!protectedSite && result === 'local') setScope('local')
    } finally {
      initializing = false
    }
  }

  useSyncStore.subscribe((state, previous) => {
    if (state.enabled && !previous.enabled) setScope('private')
  })
  void check()

  const registration = Promise.resolve()
    .then(() => navigator.serviceWorker?.register('/sw.js', { scope: '/', updateViaCache: 'none' }))
    .catch(() => undefined)

  window.addEventListener('online', () => {
    void registration.then(worker => worker?.update()).catch(() => undefined)
    if (useSyncStore.getState().enabled) resumeSyncOnReconnect()
    else void check()
  })
  return true
}
