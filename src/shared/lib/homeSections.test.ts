import { afterEach, expect, it, vi } from 'vitest'
import { exportBackup } from '@/shared/backup/export'
import { parseBackup } from '@/shared/backup/schema'
import { useSettingStore } from '@/shared/store/settingStore'
import { useTmdbStore } from '@/shared/store/tmdbStore'
import { discoverTmdb } from './discoverTmdb'
import { filterTitle, presets, sectionKey, weekDates, type HomeSection } from './homeSections'

const cms: HomeSection = { kind: 'cms', title: '甲源 · 电影', sourceId: 'a', categoryId: '7' }
const tmdb: HomeSection = {
  kind: 'tmdb',
  title: '我的片单',
  hidden: true,
  filters: { genreIds: [2, 1], originCountry: 'CN', releaseYear: 2025 },
}

afterEach(() => {
  useSettingStore.getState().resetSettings()
  vi.unstubAllGlobals()
})

it('同一筛选的栏目身份不依赖类型选择顺序和显示名称，不混用不同源的同分类 ID', () => {
  expect(sectionKey(tmdb)).toBe(
    sectionKey({
      ...tmdb,
      title: '新名称',
      filters: { ...tmdb.filters, genreIds: [1, 2] },
    }),
  )
  expect(sectionKey(cms)).not.toBe(sectionKey({ ...cms, sourceId: 'b' }))
  expect(
    filterTitle({ mediaType: 'tv', originCountry: 'CN', releaseYear: 2026, genreIds: [16] }, [
      { id: 16, name: '动画' },
    ]),
  ).toBe('中国大陆 · 2026 · 动画 · 剧集')
})

it('首页栏目随系统设置记录版本与备份，旧备份仍可使用，缺少源标识的栏目会被拒绝', () => {
  const { settingsVersion, setSystemSettings } = useSettingStore.getState()
  const sections = [cms, tmdb, ...presets]
  setSystemSettings({ homeSections: sections })
  expect(useSettingStore.getState().settingsVersion).toBe(settingsVersion + 1)
  const data = parseBackup(JSON.parse(JSON.stringify(exportBackup(['settings']))))
  expect(data.settings?.system?.homeSections).toEqual(sections)
  expect(parseBackup({ settings: { system: {} } }).settings?.system?.homeSections).toBeUndefined()
  expect(() => parseBackup({ settings: { system: { homeSections: [{ kind: 'cms' }] } } })).toThrow()
})

it('日历以本地周一开头，支持跨月、跨年和周日', () => {
  const days = weekDates(new Date(2027, 0, 3, 22))
  expect(days).toEqual([
    '2026-12-28',
    '2026-12-29',
    '2026-12-30',
    '2026-12-31',
    '2027-01-01',
    '2027-01-02',
    '2027-01-03',
  ])
})

it('独立栏目请求不改变搜索页，电影、剧集分别使用对应年份和排序字段', async () => {
  const requests: URL[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (address: string) => {
      const url = new URL(address)
      requests.push(url)
      const movie = url.pathname.includes('/movie')
      const item = movie
        ? { id: 1, title: '电影', popularity: 2 }
        : { id: 1, name: '剧集', popularity: 3 }
      return new Response(JSON.stringify({ results: [item], total_results: 1, total_pages: 2 }))
    }),
  )
  useSettingStore
    .getState()
    .setSystemSettings({ tmdbApiToken: 'test', tmdbApiBaseUrl: 'https://tmdb.example/3' })
  const previous = useTmdbStore.getState()
  const data = await discoverTmdb({
    ...tmdb.filters,
    sortBy: 'release_date',
    sortOrder: 'asc',
    minVoteAverage: 8,
  })
  expect(data.items.map(item => item.title)).toEqual(['剧集', '电影'])
  expect(requests.map(url => url.searchParams.get('sort_by'))).toEqual([
    'primary_release_date.asc',
    'first_air_date.asc',
  ])
  expect(requests[0].searchParams.get('primary_release_year')).toBe('2025')
  expect(requests[1].searchParams.get('first_air_date_year')).toBe('2025')
  expect(requests[1].searchParams.get('with_genres')).toBe('2,1')
  expect(requests[1].searchParams.get('with_origin_country')).toBe('CN')
  expect(requests[1].searchParams.get('vote_average.gte')).toBe('8')
  expect(useTmdbStore.getState()).toBe(previous)
})
