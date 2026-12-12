import type { VideoSource } from '@ouonnki/cms-core'
import { validateSource } from '@ouonnki/cms-core/source'
import { z } from 'zod'

type Entry = { raw: unknown; key?: string; fromSites?: boolean }
type Status = 'valid' | 'duplicate' | 'missing' | 'unsupported'

export interface SourceImportRow {
  name: string
  status: Status
  note: string
  source?: VideoSource
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function extractEntries(data: unknown): Entry[] {
  if (Array.isArray(data)) return data.map(raw => ({ raw }))
  if (!isObject(data) || !('api_site' in data || 'sites' in data)) return [{ raw: data }]
  const entries: Entry[] = []
  if ('api_site' in data) {
    if (!isObject(data.api_site)) entries.push({ raw: null, key: 'api_site' })
    else for (const [key, raw] of Object.entries(data.api_site)) entries.push({ key, raw })
  }
  if ('sites' in data) {
    if (!Array.isArray(data.sites)) entries.push({ raw: null, key: 'sites' })
    else for (const raw of data.sites) entries.push({ raw, fromSites: true })
  }
  return entries
}

const path = z.string().regex(/^\/(?!\/)[^\s#]*$/)
const endpoint = z.object({ path, headers: z.record(z.string(), z.string()).optional() })
const options = z.object({
  apiConfig: z.object({ search: endpoint.optional(), detail: endpoint.optional() }).optional(),
  searchPath: path.optional(),
  detailPath: path.optional(),
  timeout: z.number().nonnegative().optional(),
  retry: z.number().int().nonnegative().optional(),
  isEnabled: z.boolean().optional(),
  detailUrl: z.string().optional(),
  detail: z.string().optional(),
})

export function isSourceUrl(value: string) {
  try {
    const url = new URL(value)
    return /^https?:\/\//i.test(value) && !url.hash && !url.username && !url.password
  } catch {
    return false
  }
}

function isCmsDetail(value: string) {
  return isSourceUrl(value) && /\/provide\/vod\/?$/i.test(new URL(value).pathname)
}

function inferPath(value: string, parameter: 'wd' | 'ids') {
  const pathname = new URL(value).pathname
  if (pathname === '/' || /\/api\.php\/provide\/vod\/?$/i.test(pathname)) return
  // 外部配置的 api 字段常直接指向采集接口。保留端点，避免重复追加默认路径。
  return { path: `${pathname}?ac=videolist&${parameter}=` }
}

function parseEntry({ raw, key, fromSites }: Entry, index: number): SourceImportRow {
  const fallback = key || `第 ${index + 1} 项`
  if (!isObject(raw)) return { name: fallback, status: 'unsupported', note: '需要 JSON 对象' }
  const name = typeof raw.name === 'string' ? raw.name.trim() : ''
  const unsupported = (note: string): SourceImportRow => ({
    name: name || fallback,
    status: 'unsupported',
    note,
  })
  if (
    fromSites &&
    raw.type !== undefined &&
    ![1, '1', 'json', 'cms'].includes(raw.type as string | number)
  ) {
    return unsupported('仅支持 JSON 点播接口')
  }
  const urlValue = raw.url ?? raw.api
  const url = typeof urlValue === 'string' ? urlValue.trim() : ''
  if (!name || !url) {
    const missing = [!name && '名称', !url && '接口地址'].filter(Boolean).join('、')
    return { name: name || fallback, status: 'missing', note: `缺少${missing}` }
  }
  if (!isSourceUrl(url) || /\.(?:m3u8?|mp4|flv|js|jar|xml)$/i.test(new URL(url).pathname)) {
    return unsupported('需要 HTTP 或 HTTPS 点播接口')
  }
  const identifier = raw.id ?? key ?? raw.key ?? ''
  if (typeof identifier !== 'string' && typeof identifier !== 'number')
    return unsupported('标识格式无效')
  const id = String(identifier).trim()
  if (id.startsWith('sub:')) return unsupported('订阅标识不能用于手动源')

  const parsed = options.safeParse(raw)
  if (!parsed.success) return unsupported(`请检查 ${parsed.error.issues[0].path.join('.')}`)
  const { apiConfig, searchPath, detailPath, timeout, retry, isEnabled, detail } = parsed.data
  const explicitDetail = parsed.data.detailUrl?.trim()
  // detail 可能只是 HTML 站点根地址。只有明确的采集接口才可用于详情请求。
  const useDetail = detail && !explicitDetail && isCmsDetail(detail)
  const detailUrl = explicitDetail || (useDetail ? detail : url)
  if (!isSourceUrl(detailUrl)) return unsupported('详情接口地址无效')
  const directApi = raw.url === undefined && raw.api !== undefined
  const search =
    apiConfig?.search || (searchPath ? { path: searchPath } : directApi && inferPath(url, 'wd'))
  const detailEndpoint =
    apiConfig?.detail ||
    (detailPath
      ? { path: detailPath }
      : (useDetail || (directApi && !explicitDetail)) && inferPath(detailUrl, 'ids'))
  const source: VideoSource = {
    id,
    name,
    url,
    detailUrl,
    isEnabled: isEnabled ?? true,
    ...(timeout !== undefined ? { timeout } : {}),
    ...(retry !== undefined ? { retry } : {}),
    ...(search || detailEndpoint
      ? {
          apiConfig: {
            ...(search ? { search } : {}),
            ...(detailEndpoint ? { detail: detailEndpoint } : {}),
          },
        }
      : {}),
  }
  const validation = validateSource(source)
  if (!validation.valid) return unsupported(validation.errors.join('，'))
  return {
    name,
    status: 'valid',
    note: detail && !useDetail && !explicitDetail ? '已忽略网页详情地址，使用点播接口获取详情' : '',
    source,
  }
}

function identity(source: VideoSource) {
  return JSON.stringify([source.name.trim(), source.url.trim().replace(/\/+$/, '')])
}

/** 预览无副作用。缺少 ID 的条目只在用户确认后由 importVideoAPIs 生成 ID。 */
export function previewSourceImport(data: unknown, existing: VideoSource[]) {
  const ids = new Set(existing.map(source => source.id))
  const identities = new Set(existing.map(identity))
  const sources: VideoSource[] = []
  const rows = extractEntries(data).map((entry, index): SourceImportRow => {
    const row = parseEntry(entry, index)
    if (!row.source) return row
    const { source } = row
    const duplicateId = source.id && ids.has(source.id)
    const key = identity(source)
    if (duplicateId || identities.has(key)) {
      return {
        name: row.name,
        status: 'duplicate',
        note: duplicateId ? '标识重复' : '名称和地址重复',
      }
    }
    if (source.id) ids.add(source.id)
    identities.add(key)
    sources.push(source)
    return row
  })
  return { rows, sources }
}
