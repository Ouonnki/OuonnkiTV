import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Clapperboard, CloudOff, RefreshCw } from 'lucide-react'
import type { VideoSource } from '@ouonnki/cms-core'
import { useApiStore } from '@/shared/store/apiStore'
import { useCmsVideoList } from '@/shared/hooks/useCmsCore'
import { Button } from '@/shared/components/ui/button'
import { ContentState } from '@/shared/components/common/ContentState'
import { VideoSourceEmpty } from '@/shared/components/common/VideoSourceEmpty'
import { ContinueWatching } from './ContinueWatching'
import { HomeSections } from './HomeSections'
import { CmsMediaCarousel } from './CmsMediaCarousel'

type ReportMissing = (id: string, retry: (() => void) | null) => () => void

function SourceCarousel({ source, report }: { source: VideoSource; report: ReportMissing }) {
  const { items, loading, error, retry } = useCmsVideoList(source)
  useEffect(() => {
    if (loading || items.length) return
    return report(source.id, error ? retry : null)
  }, [source.id, items.length, loading, error, retry, report])

  return <CmsMediaCarousel title={source.name} sourceId={source.id} items={items} loading={loading} />
}

export function CmsHomeContent() {
  const sources = useApiStore(state => state.videoAPIs).filter(source => source.isEnabled)
  // 各源仍独立加载；只汇总无内容的栏目，重试不刷新已成功的轮播。
  const [missing, setMissing] = useState(new Map<string, (() => void) | null>())
  const report = useCallback<ReportMissing>((id, retry) => {
    setMissing(previous => new Map(previous).set(id, retry))
    return () => setMissing(previous => {
      const next = new Map(previous)
      next.delete(id)
      return next
    })
  }, [])
  const failed = sources.filter(source => missing.get(source.id))
  const allMissing = sources.every(source => missing.has(source.id))

  return (
    <div className="flex flex-col gap-6">
      <ContinueWatching />
      <HomeSections />
      {sources.map(source => <SourceCarousel key={source.id} source={source} report={report} />)}
      {!sources.length ? (
        <VideoSourceEmpty />
      ) : failed.length ? (
        <ContentState
          compact={!allMissing}
          error
          icon={CloudOff}
          title={`${failed.length} 个视频源加载失败`}
          description={failed.slice(0, 3).map(source => source.name).join('、') + (failed.length > 3 ? ' 等' : '')}
        >
          <Button variant="outline" onClick={() => failed.forEach(source => missing.get(source.id)?.())}>
            <RefreshCw aria-hidden /> 重试失败的视频源
          </Button>
          <Button asChild variant="ghost"><Link to="/settings/source">管理视频源</Link></Button>
        </ContentState>
      ) : allMissing ? (
        <ContentState icon={Clapperboard} title="暂无推荐影片" description="已启用的视频源没有返回推荐内容。">
          <Button asChild variant="outline"><Link to="/search">搜索影片</Link></Button>
        </ContentState>
      ) : null}
    </div>
  )
}
