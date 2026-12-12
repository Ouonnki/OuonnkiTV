import { z } from 'zod'
import { getCountryChineseName } from '@/shared/constants/countries'
import type { TmdbFilterOptions, TmdbGenre } from '@/shared/types/tmdb'

const common = { hidden: z.boolean().optional() }
const label = z.string().trim().min(1)
const country = z.string().regex(/^[A-Z]{2}$/)
const filter = z.object({
  mediaType: z.enum(['all', 'movie', 'tv']).optional(),
  genreIds: z.array(z.number().int().positive()).optional(),
  originCountry: country.optional(),
  releaseYear: z.number().int().positive().optional(),
  minVoteAverage: z.number().min(0).max(10).optional(),
  sortBy: z.enum(['popularity', 'vote_average', 'release_date']).optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
})

export const homeSectionSchema = z.discriminatedUnion('kind', [
  z.object({ ...common, kind: z.literal('cms'), title: label, sourceId: label, categoryId: label }),
  z.object({ ...common, kind: z.literal('tmdb'), title: label, filters: filter }),
  z.object({ ...common, kind: z.literal('region'), country }),
  z.object({ ...common, kind: z.literal('variety') }),
  z.object({ ...common, kind: z.literal('calendar') }),
])
export type HomeSection = z.infer<typeof homeSectionSchema>

export const presets: HomeSection[] = [
  { kind: 'region', country: 'CN' },
  { kind: 'variety' },
  { kind: 'calendar' },
]

export function sectionTitle(section: HomeSection) {
  if (section.kind === 'region') return '地区片单'
  if (section.kind === 'variety') return '综艺榜单'
  if (section.kind === 'calendar') return '每周新番'
  return section.title
}

export function sectionKey(section: HomeSection) {
  if (section.kind === 'cms') return JSON.stringify(['cms', section.sourceId, section.categoryId])
  if (section.kind !== 'tmdb') return section.kind
  const options = section.filters
  return JSON.stringify([
    'tmdb',
    options.mediaType || 'all',
    options.originCountry,
    options.releaseYear,
    [...(options.genreIds ?? [])].sort((a, b) => a - b),
    options.minVoteAverage || 0,
    options.sortBy || 'popularity',
    options.sortOrder || 'desc',
  ])
}

export function filterTitle(value: TmdbFilterOptions, genres: TmdbGenre[]) {
  const media = value.mediaType === 'movie' ? '电影' : value.mediaType === 'tv' ? '剧集' : '影视'
  const order =
    value.sortBy && { popularity: '热度', vote_average: '评分', release_date: '日期' }[value.sortBy]
  return [
    value.originCountry && getCountryChineseName(value.originCountry),
    value.releaseYear,
    ...(value.genreIds ?? []).map(id => genres.find(genre => genre.id === id)?.name || String(id)),
    media,
    value.minVoteAverage && `${value.minVoteAverage} 分以上`,
    order && order + (value.sortOrder === 'asc' ? '升序' : '降序'),
  ]
    .filter(Boolean)
    .join(' · ')
}

/** 当前本地周，使用日历日期递增以避开夏令时日长差异。 */
export function weekDates(today: Date) {
  const monday = today.getDate() - ((today.getDay() + 6) % 7)
  return Array.from({ length: 7 }, (_, index) =>
    new Date(Date.UTC(today.getFullYear(), today.getMonth(), monday + index))
      .toISOString()
      .slice(0, 10),
  )
}
