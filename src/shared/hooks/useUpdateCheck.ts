import { useEffect, useState } from 'react'
import { buildProxyRequestUrl } from '@/shared/config/api.config'
import { getPublicEnv } from '@/shared/config/runtimeEnv'
import { compareSemver } from '@/shared/lib/semver'
import { useSettingStore } from '@/shared/store/settingStore'
import { APP_VERSION, type ReleaseEntry } from '@/shared/store/updateStore'

interface UpstreamManifest {
  schema?: number
  releases: ReleaseEntry[]
}

/** 上游 manifest 中比本地新的最新版本；未配置、失败或无更新时为 null */
export interface UpstreamUpdate {
  version: string
  title?: string
  /** 发布说明或 Release 页链接；manifest 未提供时用默认仓库地址 */
  url: string
}

const DEFAULT_RELEASE_URL = 'https://github.com/Ouonnki/OuonnkiTV/releases'
const FETCH_TIMEOUT_MS = 5000

async function fetchManifest(
  requestUrl: string,
  fetchLike: typeof fetch,
): Promise<UpstreamManifest | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    const response = await fetchLike(requestUrl, { signal: controller.signal })
    if (!response.ok) return null
    return (await response.json()) as UpstreamManifest
  } finally {
    clearTimeout(timer)
  }
}

/**
 * 拉取上游 manifest 并判定是否有新版本。
 * 直连失败（跨域/网络受限）且启用了请求代理时，经代理回退重试。
 */
export async function fetchUpstreamUpdate(
  manifestUrl: string,
  fetchLike: typeof fetch = fetch,
): Promise<UpstreamUpdate | null> {
  let manifest = await fetchManifest(manifestUrl, fetchLike).catch(() => null)

  if (!manifest) {
    const { isProxyEnabled, proxyUrl } = useSettingStore.getState().network
    if (!isProxyEnabled) return null
    // 更新检测是可选增强：直连和代理都失败时静默返回
    manifest = await fetchManifest(buildProxyRequestUrl(manifestUrl, proxyUrl), fetchLike).catch(
      () => null,
    )
  }

  const latest = manifest?.releases?.[0]
  if (!latest?.version) return null
  // 仅当远端版本高于本地运行版本时提示
  if (compareSemver(latest.version, APP_VERSION) <= 0) return null

  return {
    version: latest.version,
    title: latest.title,
    url: latest.links?.[0]?.href ?? DEFAULT_RELEASE_URL,
  }
}

/** 启动后检查一次上游更新，仅当配置了 OKI_UPDATE_MANIFEST_URL 时发请求 */
export function useUpdateCheck(): UpstreamUpdate | null {
  const [upstream, setUpstream] = useState<UpstreamUpdate | null>(null)

  useEffect(() => {
    const manifestUrl = getPublicEnv('OKI_UPDATE_MANIFEST_URL')?.trim()
    if (!manifestUrl) return
    let cancelled = false
    void fetchUpstreamUpdate(manifestUrl)
      .then(result => {
        if (!cancelled) setUpstream(result)
      })
      .catch(error => {
        console.debug('update check failed', error)
      })
    return () => {
      cancelled = true
    }
  }, [])

  return upstream
}
