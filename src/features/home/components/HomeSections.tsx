import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useCmsVideoList } from '@/shared/hooks/useCmsCore'
import { useTmdbEnabled } from '@/shared/hooks/useTmdbMode'
import { getCountryChineseName } from '@/shared/constants/countries'
import { discoverTmdb } from '@/shared/lib/discoverTmdb'
import { sectionKey, sectionTitle, weekDates, type HomeSection } from '@/shared/lib/homeSections'
import { buildBrowsePath } from '@/shared/lib/routes'
import { useApiStore } from '@/shared/store/apiStore'
import { useSettingStore } from '@/shared/store/settingStore'
import { Button } from '@/shared/components/ui/button'
import type { TmdbMediaItem } from '@/shared/types/tmdb'
import { useHomeSections } from '../hooks/useHomeSections'
import { HomeSectionManager } from './HomeSectionManager'
import { CmsMediaCarousel } from './CmsMediaCarousel'
import { MediaCarousel } from './MediaCarousel'

type CmsSection = Extract<HomeSection, { kind: 'cms' }>
type TmdbSection = Exclude<HomeSection, CmsSection>

function PinnedCategory({ section }: { section: CmsSection }) {
  const { sourceId, categoryId, title } = section
  const source = useApiStore(state =>
    state.videoAPIs.find(item => item.id === sourceId && item.isEnabled),
  )
  const { items, loading, error, retry } = useCmsVideoList(source ?? null, { categoryId })
  if (source && (loading || items.length)) {
    return (
      <CmsMediaCarousel
        sourceId={sourceId}
        categoryId={categoryId}
        title={title}
        items={items}
        loading={loading}
      />
    )
  }
  return (
    <div className="space-y-2 px-1">
      <h2 className="text-xl font-semibold">{title}</h2>
      {!source ? (
        <Link className="text-muted-foreground text-sm underline" to="/settings/source">
          原视频源不可用，请检查设置
        </Link>
      ) : error ? (
        <Button size="sm" variant="outline" onClick={retry}>
          请求失败，重试
        </Button>
      ) : (
        <Link
          className="text-muted-foreground text-sm underline"
          to={buildBrowsePath(sourceId, categoryId)}
        >
          暂无内容，查看分类
        </Link>
      )}
    </div>
  )
}

function loadSection(section: TmdbSection, date: string) {
  switch (section.kind) {
    case 'tmdb':
      return discoverTmdb(section.filters)
    case 'region':
      return discoverTmdb({ mediaType: 'all', originCountry: section.country })
    case 'variety':
      return discoverTmdb({ mediaType: 'tv', genreIds: [10764, 10767] }, 1, { anyGenre: true })
    case 'calendar':
      return discoverTmdb({ mediaType: 'tv', genreIds: [16], originCountry: 'JP' }, 1, {
        airDate: date,
      })
  }
}

const weekdays = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']

function PinnedDiscover({ section }: { section: TmdbSection }) {
  const system = useSettingStore(state => state.system)
  const [today] = useState(() => new Date())
  const dates = useMemo(() => weekDates(today), [today])
  const [date, setDate] = useState(dates[(today.getDay() + 6) % 7])
  const [revision, setRevision] = useState(0)
  const request = useMemo(
    () => ({ section, date, revision, system }),
    [section, date, revision, system],
  )
  const [response, setResponse] = useState<{
    request: typeof request
    items: TmdbMediaItem[] | null
  }>()
  const items = response?.request === request ? response.items : undefined

  useEffect(() => {
    let active = true
    loadSection(request.section, request.date).then(
      data => {
        if (active) setResponse({ request, items: data.items })
      },
      () => {
        if (active) setResponse({ request, items: null })
      },
    )
    return () => {
      active = false
    }
  }, [request])

  const title =
    sectionTitle(section) +
    (section.kind === 'region' ? ` · ${getCountryChineseName(section.country)}` : '')
  return (
    <section className="min-w-0 space-y-2" aria-label={title}>
      <h2 className="px-1 text-xl font-semibold break-words">{title}</h2>
      {section.kind === 'calendar' && (
        <div className="space-y-2 px-1">
          <p className="text-muted-foreground text-xs">
            日本动画 · 按 TMDB 剧集播出日期展示，片源上架时间可能不同。
          </p>
          <div className="grid max-w-xl grid-cols-7 gap-1">
            {dates.map((day, index) => (
              <Button
                key={day}
                variant={day === date ? 'default' : 'ghost'}
                aria-label={`${weekdays[index]} ${day}`}
                aria-pressed={day === date}
                className="h-auto min-w-0 flex-col gap-0.5 px-0 py-1.5 text-xs"
                onClick={() => setDate(day)}
              >
                {weekdays[index]}
                <span className="text-[11px] tabular-nums">{day.slice(5).replace('-', '/')}</span>
              </Button>
            ))}
          </div>
        </div>
      )}
      {items === undefined ? (
        <p className="text-muted-foreground px-1 text-sm" role="status">
          正在加载…
        </p>
      ) : items === null ? (
        <Button size="sm" variant="outline" onClick={() => setRevision(value => value + 1)}>
          加载失败，重试
        </Button>
      ) : items.length ? (
        <MediaCarousel title={title} hideTitle items={items} />
      ) : (
        <p className="text-muted-foreground px-1 text-sm">
          {section.kind === 'calendar' ? '当日暂无播出信息' : '暂无符合条件的作品'}
        </p>
      )}
    </section>
  )
}

export function HomeSections() {
  const { sections, save } = useHomeSections()
  const enabled = useTmdbEnabled()
  return (
    <>
      <div className="flex justify-end px-1">
        <HomeSectionManager sections={sections} enabled={enabled} save={save} />
      </div>
      {sections.map(section => {
        if (section.hidden) return null
        if (section.kind === 'cms')
          return <PinnedCategory key={sectionKey(section)} section={section} />
        return enabled ? <PinnedDiscover key={sectionKey(section)} section={section} /> : null
      })}
    </>
  )
}
