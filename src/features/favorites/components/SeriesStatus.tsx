import { NavLink } from 'react-router'
import { useSeriesUpdates } from '@/features/history/hooks/useSeriesUpdates'
import type { SeriesTarget } from '@/features/history/utils/seriesProgress'
import { buildTmdbDetailPath } from '@/shared/lib/routes'

export function SeriesStatus({ target }: { target: SeriesTarget }) {
  const update = useSeriesUpdates(state => state.updates[target.key])
  const episodes = update?.episodes ?? []
  const latest = episodes.at(-1)
  const remaining = target.watched ? episodes.filter(ep => ep.number > target.watched!).length : 0
  const needsSource = !target.source?.isEnabled || !target.vodId
  return (
    <div className="text-muted-foreground mt-1 space-y-1 text-xs leading-5" aria-live="polite">
      {target.watched && <p>已看至第 {target.watched} 集</p>}
      {needsSource ? (
        <NavLink
          className="text-primary inline-flex min-h-6 items-center rounded-sm py-1.5 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          to={
            target.tmdbId
              ? buildTmdbDetailPath('tv', target.tmdbId)
              : '/settings/source#source-links'
          }
        >
          {target.tmdbId ? '去详情页选择片源' : '检查视频源'}
        </NavLink>
      ) : latest ? (
        <>
          <p>片源已上架至第 {latest.number} 集</p>
          {remaining > 0 && <p className="text-primary font-semibold">{remaining} 集未看</p>}
        </>
      ) : (
        !update?.failed && <p>{update?.loading ? '检查中…' : '暂未确认可播集数'}</p>
      )}
      {update?.failed && <p>{latest ? '刷新失败，显示上次结果' : '暂时无法获取片源'}</p>}
      {update?.scheduled && <p>预计播出 {update.scheduled}</p>}
      {update?.scheduleFailed && <p>{update.scheduled ? '播期未更新' : '播期暂不可用'}</p>}
    </div>
  )
}
