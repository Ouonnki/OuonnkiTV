import type { DetailResult } from '@ouonnki/cms-core'
import { extractSeasonHints, parseEpisodeNumber } from '@/shared/lib/episodeNumbers'

export function episodeNames(detail: DetailResult): string[] {
  const labels = detail.videoInfo?.episodes_names
  return detail.episodes.map((_, index) => labels?.[index] || `第${index + 1}集`)
}

// 只认可明确的集号。“花絮 1”、“第 1 集预告”和日期都不参与自动换源。
export function numberFromLabel(label: string): number | null {
  const text = label.normalize('NFKC').replace(/\s+/g, '')
  const match = /^(?:S\d{1,2}|第[\d一二两三四五六七八九十]+季)?(?:EP?|第)?([\d一二两三四五六七八九十〇零]{1,4})(?:集|话|話|期)?$/i.exec(text)
  return match ? parseEpisodeNumber(match[1]) : null
}

export function sameEpisodeLabel(first: string, second: string): boolean {
  if (first === second) return true
  const number = numberFromLabel(first)
  if (number === null || number !== numberFromLabel(second)) return false
  const seasons = new Set([...extractSeasonHints(first), ...extractSeasonHints(second)])
  return seasons.size <= 1
}

/** 续看时优先核实历史集名，源列表变化后不能盲目沿用原下标。 */
export function resolveHistoryEpisode(labels: string[], index: number, name?: string | null): number {
  if (!name || !labels.length || labels[index] === name) return index
  const matches = labels.flatMap((label, i) => sameEpisodeLabel(name, label) ? [i] : [])
  return matches.length === 1 ? matches[0] : -1
}

export function detailSeason(detail: DetailResult, index: number): number | undefined {
  const info = detail.videoInfo
  const hints = extractSeasonHints(info?.episodes_names?.[index] ?? '')
  if (hints.length === 1) return hints[0]
  const seasons = extractSeasonHints([info?.title, info?.remarks, info?.type].join(' '))
  return seasons.length === 1 ? seasons[0] : undefined
}

type SwitchResult = { index: number } | { reason: string }

export function resolveEpisodeSwitch(
  current: DetailResult,
  target: DetailResult,
  selected: number,
  season: number | null,
  movie: boolean,
  candidateSeasons: number[] = [],
): SwitchResult {
  const from = episodeNames(current)
  const to = episodeNames(target)
  if (movie && from.length === 1 && to.length === 1 && !/预告|花絮|剪辑/.test(to[0])) {
    return { index: 0 }
  }

  const seasons = new Set(candidateSeasons)
  if (season) seasons.add(season)
  for (const detail of [current, target]) {
    const info = detail.videoInfo
    for (const n of extractSeasonHints([info?.title, info?.remarks, info?.type].join(' '))) {
      seasons.add(n)
    }
  }
  for (const label of [from[selected], ...to]) {
    if (label) extractSeasonHints(label).forEach(n => seasons.add(n))
  }
  if (seasons.size > 1) return { reason: '两个视频源的季数不一致' }

  const wanted = numberFromLabel(from[selected] ?? '')
  if (!wanted) return { reason: '无法确认当前集号' }
  const numbers = to.map(numberFromLabel)
  const index = numbers.indexOf(wanted)
  if (index < 0) return { reason: '新视频源中未找到当前集' }
  if (numbers.lastIndexOf(wanted) !== index) return { reason: '新视频源中有多个相同集号' }
  const original = from.map(numberFromLabel)
  const available = new Set(numbers)
  if (original.some(n => n !== null && !available.has(n))) {
    return { reason: '新视频源的分集列表不完整' }
  }
  for (const list of [original, numbers]) {
    let previous = 0
    for (const n of list) {
      if (n === null) continue
      if (n < previous) return { reason: '分集顺序不一致或为倒序' }
      if (previous && n > previous + 1) return { reason: '分集列表可能缺集' }
      previous = n
    }
  }
  return { index }
}
