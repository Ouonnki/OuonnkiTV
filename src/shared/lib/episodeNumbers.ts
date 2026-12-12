export const parseEpisodeNumber = (value: string): number | null => {
  const normalized = value.replace(/\s+/g, '')
  if (!normalized) return null
  if (/^\d+$/.test(normalized)) return Number(normalized)

  const map: Record<string, number> = {
    零: 0,
    〇: 0,
    一: 1,
    二: 2,
    两: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
  }

  if (normalized === '十') return 10

  if (normalized.includes('十')) {
    const [left, right] = normalized.split('十')
    const tens = left ? map[left] : 1
    const units = right ? map[right] || 0 : 0
    if (Number.isFinite(tens)) {
      return tens * 10 + units
    }
  }

  if (normalized.length === 1 && normalized in map) {
    return map[normalized]
  }

  return null
}

export const extractSeasonHints = (text: string): number[] => {
  const hints = new Set<number>()

  const seasonRegex = /(?:第\s*([0-9一二两三四五六七八九十〇零]{1,3})\s*[季部篇])|(?:\bS(?:EASON)?\s*0*([0-9]{1,2})(?=\b|E\d))|(?:\b([0-9]{1,2})\s*季\b)/gi

  let match: RegExpExecArray | null = seasonRegex.exec(text)
  while (match) {
    const [, cnValue, enValue, numValue] = match
    const numeric = enValue || numValue
    const seasonNumber = numeric
      ? Number.parseInt(numeric, 10)
      : cnValue
        ? parseEpisodeNumber(cnValue)
        : null

    if (seasonNumber && Number.isFinite(seasonNumber) && seasonNumber > 0 && seasonNumber < 100) {
      hints.add(seasonNumber)
    }

    match = seasonRegex.exec(text)
  }

  return Array.from(hints)
}
