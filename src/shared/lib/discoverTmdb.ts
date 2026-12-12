import { useSettingStore } from '@/shared/store/settingStore'
import type { TmdbFilterOptions, TmdbMediaType } from '@/shared/types/tmdb'
import { getTmdbClient, normalizeToMediaItem } from './tmdb'

interface DiscoverOptions {
  airDate?: string
  anyGenre?: boolean
}

function params(
  filters: TmdbFilterOptions,
  type: TmdbMediaType,
  page: number,
  options: DiscoverOptions,
) {
  const dateField = type === 'movie' ? 'primary_release_date' : 'first_air_date'
  const sort = filters.sortBy === 'release_date' ? dateField : filters.sortBy
  const order = filters.sortOrder ?? 'desc'
  const score = filters.minVoteAverage
  return {
    page,
    language: useSettingStore.getState().system.tmdbLanguage,
    sort_by: sort ? (`${sort}.${order}` as const) : ('popularity.desc' as const),
    with_genres: filters.genreIds?.join(options.anyGenre ? '|' : ','),
    with_origin_country: filters.originCountry,
    primary_release_year: type === 'movie' ? filters.releaseYear : undefined,
    first_air_date_year: type === 'tv' ? filters.releaseYear : undefined,
    'vote_average.gte': score,
    'vote_count.gte': score ? 50 : undefined,
    // 每周新番按剧集播期筛选，而非整部剧的首播日期。
    'air_date.gte': options.airDate,
    'air_date.lte': options.airDate,
    timezone: options.airDate ? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined,
  }
}

/** 搜索页和首页共用取数与筛选语义，调用方各自维护结果和加载状态。 */
export async function discoverTmdb(
  filters: TmdbFilterOptions,
  page = 1,
  options: DiscoverOptions = {},
) {
  const client = getTmdbClient()
  const types: TmdbMediaType[] =
    filters.mediaType && filters.mediaType !== 'all' ? [filters.mediaType] : ['movie', 'tv']
  const responses = await Promise.all(
    types.map(async type => {
      const query = params(filters, type, page, options)
      const response =
        type === 'movie' ? await client.discover.movie(query) : await client.discover.tvShow(query)
      return {
        items: response.results.map((raw: unknown) =>
          normalizeToMediaItem(raw as Record<string, unknown>, type),
        ),
        totalPages: response.total_pages,
        totalResults: response.total_results,
      }
    }),
  )
  const items = responses.flatMap(response => response.items)
  if (types.length > 1) items.sort((a, b) => b.popularity - a.popularity)
  return {
    items,
    totalPages: Math.max(...responses.map(entry => entry.totalPages)),
    totalResults: responses.reduce((count, entry) => count + entry.totalResults, 0),
  }
}
