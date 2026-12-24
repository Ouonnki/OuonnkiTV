import type { VideoItem } from '@ouonnki/cms-core'
import { extractSeasonHints } from '@/shared/lib/episodeNumbers'
import type { CmsPlaybackState } from '@/shared/types/video'

type PlayableItem = VideoItem & { source_code: string }
interface Work {
  key: string
  items: PlayableItem[]
  year: string
  movie: boolean
}

export interface DirectCard {
  key: string
  item: PlayableItem
  items: PlayableItem[]
  state?: CmsPlaybackState
}

export interface DirectFilters {
  grouped: boolean
  source: string
  year: string
}

export const defaultFilters: DirectFilters = { grouped: true, source: '', year: '' }

function normalized(value?: string) {
  return String(value ?? '')
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
}

function workIdentity(item: PlayableItem, year: string) {
  const title = normalized(item.vod_name).replace(/([\u3400-\u9fff]) (?=[\u3400-\u9fff])/g, '$1')
  const category = normalized(item.type_name)
  const text = [title, category, normalized(item.vod_remarks)].join(' ')
  if (!title || !year || !category || /预告|花絮|解说|剪辑|速看|合集|片段/.test(text)) return

  const movie =
    /电影|^(?:movie|film|动作片|喜剧片|爱情片|科幻片|恐怖片|剧情片|战争片|动画片|纪录片)$/.test(
      category,
    )
  const series = /电视剧|连续剧|剧集|剧$|动漫|综艺|番剧|^(?:tv|series)$/.test(category)
  const seasons = extractSeasonHints(text)
  // 只有类型和季信息明确时才跨源合并。未标季的剧集不假定为第一季。
  if (movie === series || seasons.length !== (movie ? 0 : 1)) return
  const name = movie
    ? title
    : title
        .replace(/\s*(?:第\s*[0-9一二两三四五六七八九十〇零]+\s*季|s(?:eason)?\s*\d+)$/i, '')
        .trim()
  if (!name) return
  return { key: JSON.stringify([name, year, category, seasons[0]]), movie }
}

/** 保持先到的卡片位置。单个源内同名不同 ID 的条目不能互相替换。 */
export function directResults(items: VideoItem[], filters = defaultFilters) {
  const works: Work[] = []
  const groups = new Map<string, Work>()
  const sources = new Map<string, string>()
  const years = new Set<string>()
  const seen = new Set<string>()

  for (const raw of items) {
    const id = String(raw.vod_id ?? '').trim()
    if (!raw.source_code || !id) continue
    const item = { ...raw, vod_id: id, source_code: String(raw.source_code) }
    const key = JSON.stringify([item.source_code, id])
    if (seen.has(key)) continue
    seen.add(key)
    const yearValue = normalized(item.vod_year)
    const year = /^(18|19|20|21)\d{2}$/.test(yearValue) ? yearValue : ''
    sources.set(item.source_code, item.source_name || item.source_code)
    if (year) years.add(year)
    const identity = filters.grouped && workIdentity(item, year)
    const existing = identity && groups.get(identity.key)
    if (existing && !existing.items.some(entry => entry.source_code === item.source_code)) {
      existing.items.push(item)
      continue
    }
    const work = {
      // 聚合卡片用作品标识作为 key，并发返回顺序变化不能改变同一作品的焦点与 React 身份。
      key: identity && !existing ? identity.key : key,
      items: [item],
      year,
      movie: identity ? identity.movie : false,
    }
    if (identity && !existing) groups.set(identity.key, work)
    works.push(work)
  }

  // 在分组完成后筛选。选中的来源作为默认播放入口，其余同片来源仍可在播放器中选择。
  const cards: DirectCard[] = []
  for (const work of works) {
    if (filters.year && work.year !== filters.year) continue
    const item = filters.source
      ? work.items.find(candidate => candidate.source_code === filters.source)
      : work.items[0]
    if (!item) continue
    const state =
      work.items.length > 1
        ? {
            cmsMovie: work.movie,
            cmsCandidates: work.items.map(candidate => ({
              sourceCode: candidate.source_code,
              vodId: candidate.vod_id,
            })),
          }
        : undefined
    cards.push({ key: work.key, item, items: work.items, state })
  }

  return {
    cards,
    sources,
    years: Array.from(years).sort().reverse(),
  }
}
