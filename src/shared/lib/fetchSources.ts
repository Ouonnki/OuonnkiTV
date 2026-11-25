import { buildProxyRequestUrl } from '@/shared/config/api.config'
import { useSettingStore } from '@/shared/store/settingStore'

/**
 * 拉取远程 JSON 数据。
 * 启用代理时通过统一代理请求，避免浏览器直连第三方源时被跨域策略拦截。
 */
export async function fetchRemoteJson(url: string): Promise<unknown> {
  const { isProxyEnabled, proxyUrl } = useSettingStore.getState().network
  const requestUrl = isProxyEnabled ? buildProxyRequestUrl(url, proxyUrl) : url
  const response = await fetch(requestUrl)

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${response.statusText}`)
  }

  return response.json()
}
