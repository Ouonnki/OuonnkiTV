export interface Channel {
  id: string
  name: string
  group: string
  guideId: string
  url: string
}

export interface Programme {
  title: string
  start: number
  stop?: number
}

export type Guide = Record<string, Programme[]>

export function webUrl(raw: string, base?: string) {
  try {
    const url = new URL(raw, base)
    if ((url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password) {
      return url.href
    }
  } catch {
    // 不支持的地址只影响当前频道。
  }
  return ''
}

function metadata(line: string) {
  const attributes = new Map<string, string>()
  let split = -1
  let quote = ''
  for (let i = 0; i < line.length; i++) {
    const char = line[i]
    if (char === quote) quote = ''
    else if (!quote && (char === '"' || char === "'")) quote = char
    else if (!quote && char === ',') {
      split = i
      break
    }
  }
  const head = split < 0 ? line : line.slice(0, split)
  for (const match of head.matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s]+))/g)) {
    attributes.set(match[1].toLowerCase(), (match[2] ?? match[3] ?? match[4]).trim())
  }
  return {
    name: (split < 0 ? '' : line.slice(split + 1).trim()) || attributes.get('tvg-name') || '',
    group: attributes.get('group-title') || '',
    guideId: attributes.get('tvg-id') || '',
  }
}

/** 仅读取频道元数据与地址。播放清单中的指令和请求头不执行。 */
export function parseChannels(text: string, base?: string) {
  const channels: Channel[] = []
  const seen = new Set<string>()
  let skipped = 0
  let info: ReturnType<typeof metadata> | undefined
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    if (/^#EXT-X-(?:STREAM-INF|TARGETDURATION|MEDIA-SEQUENCE):/i.test(line)) {
      throw new Error('这是单个频道的媒体清单，请导入包含频道名称和播放地址的 M3U 列表')
    }
    if (/^#EXTINF:/i.test(line)) {
      if (info) skipped++
      info = metadata(line)
      continue
    }
    if (info && /^#EXTGRP:/i.test(line)) info.group = line.slice(8).trim()
    if (line.startsWith('#')) continue
    const url = webUrl(line, base)
    const name = info?.name
    const group = info?.group || '未分组'
    const guideId = info?.guideId || ''
    info = undefined
    const id = JSON.stringify([group, name, guideId])
    if (!url || !name || seen.has(id)) {
      skipped++
      continue
    }
    seen.add(id)
    channels.push({ id, name, group, guideId, url })
  }
  if (info) skipped++
  if (!channels.length) throw new Error('未找到可导入的频道，请检查 EXTINF 名称和 HTTP(S) 地址')
  return { channels, skipped }
}

/** XMLTV 不带时区时采用 UTC，支持带正负时区的分钟和秒时间戳。 */
export function parseTime(raw: string | null): number | undefined {
  const match =
    /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?(?:\s*(?:UTC|GMT|Z|([+-])(\d\d)(\d\d)))?$/.exec(
      raw?.trim() || '',
    )
  if (!match) return
  const [year, month, day, hour, minute, second] = match
    .slice(1, 7)
    .map(value => Number(value || 0))
  const zoneHour = Number(match[8] || 0)
  const zoneMinute = Number(match[9] || 0)
  const utc = Date.UTC(year, month - 1, day, hour, minute, second)
  if (
    new Date(utc).getUTCDate() !== day ||
    month < 1 ||
    month > 12 ||
    hour > 23 ||
    minute > 59 ||
    second > 59 ||
    zoneHour > 23 ||
    zoneMinute > 59
  )
    return
  return utc - (match[7] === '-' ? -1 : 1) * (zoneHour * 60 + zoneMinute) * 60000
}

export function parseGuide(text: string, channels: Channel[]) {
  if (/<!ENTITY/i.test(text)) throw new Error('节目单不支持 XML 自定义实体')
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  if (doc.documentElement.nodeName !== 'tv' || doc.querySelector('parsererror')) {
    throw new Error('无法读取 XMLTV 节目单')
  }
  const names = new Map<string, string>()
  for (const channel of doc.querySelectorAll('channel[id]')) {
    for (const label of channel.querySelectorAll('display-name')) {
      names.set(label.textContent?.trim() || '', channel.getAttribute('id')!)
    }
  }
  const lookup = channels.map(channel => ({
    id: channel.id,
    key: channel.guideId || names.get(channel.name) || channel.name,
  }))
  const accepted = new Set(lookup.map(entry => entry.key))
  const entries = new Map<string, Programme[]>()
  for (const item of doc.querySelectorAll('programme[channel]')) {
    const key = item.getAttribute('channel')!
    if (!accepted.has(key)) continue
    const title = item.querySelector('title')?.textContent?.trim()
    const start = parseTime(item.getAttribute('start'))
    const stop = parseTime(item.getAttribute('stop'))
    if (!title || start === undefined || (stop !== undefined && stop <= start)) continue
    const list = entries.get(key) ?? []
    list.push({ title, start, stop })
    entries.set(key, list)
  }
  if (!entries.size) throw new Error('节目单没有匹配频道，请检查频道 ID 和播出日期')
  const guide: Guide = {}
  for (const list of entries.values()) list.sort((a, b) => a.start - b.start)
  for (const { id, key } of lookup) {
    const list = entries.get(key)
    if (list) guide[id] = list
  }
  return guide
}

export function schedule(list: Programme[], now: number) {
  const nextIndex = list.findIndex(item => item.start > now)
  const previous = list[(nextIndex === -1 ? list.length : nextIndex) - 1]
  const until = previous?.stop ?? list[nextIndex]?.start
  return {
    current: until && now < until ? previous : undefined,
    upcoming: nextIndex < 0 ? [] : list.slice(nextIndex, nextIndex + 5),
  }
}
