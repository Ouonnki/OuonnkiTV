import type { VideoSource } from '@ouonnki/cms-core'
import { validateSource } from '@ouonnki/cms-core/source'
import { v5 as uuidv5 } from 'uuid'

// 只复用上次快照验证过的旧链接，绝不按新列表的位置生成别名。
type SubscriptionSource = VideoSource & { legacySourceCode?: string }

export function isLegacySourceCode(id: string): boolean {
  return /^sub:.+:\d+$/.test(id)
}

export function resolvePlaybackSource(
  sources: SubscriptionSource[],
  sourceCode: string,
  expectedName?: string,
): VideoSource | undefined {
  if (!isLegacySourceCode(sourceCode)) return sources.find(source => source.id === sourceCode)
  const candidates = sources.filter(
    source => source.id === sourceCode || source.legacySourceCode === sourceCode,
  )
  if (candidates.length !== 1) return undefined
  const [candidate] = candidates
  if (expectedName && candidate.name !== expectedName) return undefined
  return candidate
}

function sourceUrl(value: string): string {
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('订阅源地址必须为 HTTP 或 HTTPS')
  url.hash = ''
  return url.href
}

/** 整批校验后再替换，坏响应不能当成删源。稳定 ID 不带明文 URL、令牌或列表位置。 */
export function buildSubscriptionSources(
  subscriptionId: string,
  raw: unknown,
  previous: SubscriptionSource[],
  defaults: { defaultTimeout: number; defaultRetry: number },
): SubscriptionSource[] {
  if (!Array.isArray(raw)) throw new Error('返回数据不是数组格式')
  const prefix = `sub:${subscriptionId}:`
  const oldSources = previous.filter(s => s.id.startsWith(prefix))
  const oldById = new Map(oldSources.map(s => [s.id, s]))
  const ids = new Set<string>()
  const sources = raw.map((value: Partial<VideoSource>, index): SubscriptionSource => {
    if (
      !value ||
      !validateSource(value).valid ||
      !value.name ||
      !value.url ||
      (value.isEnabled !== undefined && typeof value.isEnabled !== 'boolean') ||
      (value.detailUrl !== undefined && typeof value.detailUrl !== 'string')
    ) {
      throw new Error(`第 ${index + 1} 个订阅源配置无效，保留上次的列表`)
    }
    const url = sourceUrl(value.url)
    if (value.detailUrl) sourceUrl(value.detailUrl)
    const upstream =
      typeof value.id === 'string' || typeof value.id === 'number' ? String(value.id).trim() : ''
    const key = upstream ? `id:${upstream}` : `url:${url}`
    const id = `${prefix}v2-${uuidv5(key, uuidv5.URL)}`
    if (ids.has(id)) throw new Error(`第 ${index + 1} 个订阅源标识重复，保留上次的列表`)
    ids.add(id)
    const current = oldById.get(id)
    if (current && current.name !== value.name.trim() && sourceUrl(current.url) !== url) {
      throw new Error(`第 ${index + 1} 个订阅源同时变更名称和地址，无法确认身份，保留上次的列表`)
    }
    const source: SubscriptionSource = {
      id,
      name: value.name.trim(),
      url: value.url.trim(),
      detailUrl: value.detailUrl || value.url.trim(),
      timeout: value.timeout ?? defaults.defaultTimeout,
      retry: value.retry ?? defaults.defaultRetry,
      ...(value.apiConfig ? { apiConfig: value.apiConfig } : {}),
      isEnabled: current?.isEnabled ?? value.isEnabled ?? true,
      ...(current?.legacySourceCode ? { legacySourceCode: current.legacySourceCode } : {}),
      updatedAt: current?.updatedAt ?? new Date(),
    }
    if (current && JSON.stringify(source) !== JSON.stringify(current)) source.updatedAt = new Date()
    return source
  })
  for (const old of oldSources) {
    if (!isLegacySourceCode(old.id)) continue
    const matches = sources.filter(
      s => s.name === old.name && sourceUrl(s.url) === sourceUrl(old.url),
    )
    if (matches.length !== 1 || oldSources.filter(s => s.name === old.name).length !== 1) continue
    const [next] = matches
    if (!next.legacySourceCode) {
      next.legacySourceCode = old.id
      next.isEnabled = old.isEnabled
    }
  }
  return sources
}
