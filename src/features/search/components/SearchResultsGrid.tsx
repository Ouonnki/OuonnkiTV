import type { TmdbMediaItem } from '@/shared/types/tmdb'
import { useMemo, useState } from 'react'
import { Button } from '@/shared/components/ui/button'
import { useInfiniteScroll } from '@/shared/hooks/useInfiniteScroll'
import { MediaPosterCard } from '@/shared/components/common/MediaPosterCard'
import { CloudOff, SearchX } from 'lucide-react'
import { ContentState } from '@/shared/components/common/ContentState'
import { VideoSourceEmpty } from '@/shared/components/common/VideoSourceEmpty'
import { Skeleton } from '@/shared/components/ui/skeleton'
import { cn } from '@/shared/lib/utils'
import { AspectRatio } from '@/shared/components/ui/aspect-ratio'
import type { SearchMode } from './SearchModeToggle'
import { DirectResultCard } from './DirectResultCard'
import { DirectResultFilters } from './DirectResultFilters'
import { defaultFilters, directResults } from '../lib/directResults'
import { SourceStatusBadge } from './SourceStatusBadge'
import { canRetry, type DirectSearchSnapshot } from '../hooks/directSearch.utils'
import { getPosterUrl } from '@/shared/lib/tmdb'
import { buildTmdbDetailPath } from '@/shared/lib/routes'

interface SearchResultsGridProps {
  /** 搜索模式 */
  mode: SearchMode
  /** TMDB 搜索结果 */
  tmdbResults?: TmdbMediaItem[]
  /** 直连搜索结果和各源状态 */
  search?: DirectSearchSnapshot
  /** 是否加载中 */
  loading: boolean
  /** 总结果数量（来自 API 分页信息） */
  totalResults?: number
  /** 是否正在搜索新查询（用于显示骨架屏） */
  isSearchingNewQuery?: boolean
  /** 是否还有更多内容 */
  hasMore?: boolean
  retryPage?: () => void
  /** 哨兵元素引用（用于滚动加载） */
  sentinelRef?: React.RefObject<HTMLDivElement | null>
  className?: string
}

// 骨架屏数量
const SKELETON_COUNT = 20

/**
 * ResultSkeleton - 结果骨架屏
 */
function ResultSkeleton() {
  return (
    <div className="space-y-2">
      <div className="overflow-hidden rounded-lg">
        <AspectRatio ratio={2 / 3}>
          <Skeleton className="h-full w-full" />
        </AspectRatio>
      </div>
      <Skeleton className="h-4 w-3/4" />
    </div>
  )
}


/**
 * SearchResultsGrid - 搜索结果网格组件
 */
export function SearchResultsGrid({
  mode,
  tmdbResults = [],
  search,
  loading,
  totalResults,
  isSearchingNewQuery,
  hasMore = false,
  retryPage,
  sentinelRef,
  className,
}: SearchResultsGridProps) {
  // TMDB 模式：显示所有结果
  if (mode === 'tmdb') {
    const results = tmdbResults
    const hasResults = results.length > 0
    // 判断骨架屏显示：
    // 1. 正在加载且没有已有结果（首次加载）
    // 2. 正在搜索新查询（更换关键词或切换筛选）
    const showSkeleton = loading && (!hasResults || isSearchingNewQuery)

    return (
      <div className={cn('space-y-6', className)}>
        {/* 结果统计 - 仅在非加载状态且有 totalResults 时显示 */}
        {!loading && hasResults && totalResults !== undefined && (
          <div className="text-muted-foreground text-sm">
            共找到 <span className="text-primary font-medium">{totalResults}</span> 个结果
            {results.length !== totalResults && (
              <>，已显示 <span className="text-primary font-medium">{results.length}</span> 个</>
            )}
          </div>
        )}

        {/* 内容区域 */}
        <div>
          {showSkeleton ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 2xl:grid-cols-8">
              {Array.from({ length: SKELETON_COUNT }).map((_, index) => (
                <ResultSkeleton key={index} />
              ))}
            </div>
          ) : hasResults ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 2xl:grid-cols-8">
              {results.map(item => (
                <div key={`${item.mediaType}-${item.id}`}>
                  <MediaPosterCard
                    to={buildTmdbDetailPath(item.mediaType, item.id)}
                    posterUrl={getPosterUrl(item.posterPath, 'w342') || null}
                    title={item.title}
                    year={item.releaseDate ? item.releaseDate.split('-')[0] : undefined}
                    rating={item.voteAverage}
                  />
                </div>
              ))}
            </div>
          ) : (
            <ContentState
              compact
              icon={SearchX}
              title={totalResults === 0 ? '未找到相关内容，试试其他关键词' : '暂无符合筛选条件的影片'}
              description={totalResults === 0 ? undefined : '试试调整或清空上方的筛选条件。'}
            />
          )}
        </div>

        {/* 加载更多状态 - 哨兵元素始终渲染，但只在有结果时显示内容 */}
        <div ref={sentinelRef} className="py-8 flex justify-center min-h-[60px]">
          {retryPage ? (
            <Button variant="outline" onClick={retryPage}>重试加载下一页</Button>
          ) : hasResults ? (
            loading ? (
              <div className="text-muted-foreground text-sm flex items-center gap-2">
                <div className="animate-spin h-4 w-4 border-2 border-primary border-t-transparent rounded-full" />
                加载下一页...
              </div>
            ) : hasMore ? (
              <div className="text-muted-foreground text-sm">
                下滑加载更多
              </div>
            ) : (
              <div className="text-muted-foreground text-sm">
                已加载全部内容
              </div>
            )
          ) : null}
        </div>
      </div>
    )
  }

  return <DirectGrid search={search} loading={loading} className={className} />
}

function DirectGrid({ search, loading, className }: Pick<SearchResultsGridProps, 'search' | 'loading' | 'className'>) {
  const [filters, setFilters] = useState(defaultFilters)
  const { cards, sources, years } = useMemo(
    () => directResults(search?.results ?? [], filters),
    [search?.results, filters],
  )
  const filtered = Boolean(filters.source || filters.year)
  const hasResults = Boolean(search?.results.length)
  const progress = search?.progress ?? []
  const hasFailures = progress.some(entry => canRetry(entry.status))
  const hasMore = progress.some(entry => entry.hasMore)
  // 筛选仅作用于已加载结果。空筛选时避免哨兵连续请求所有剩余页。
  const { sentinelRef } = useInfiniteScroll({
    hasMore,
    isLoading: loading,
    canLoadMore: !loading,
    disabled: filtered,
    onLoadMore: () => search?.loadMore(),
  })

  return (
    <div className={cn('space-y-5', className)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {hasResults && (
          <DirectResultFilters sources={sources} years={years} value={filters} onChange={setFilters} />
        )}
        <div className="flex w-full items-center justify-between gap-3 sm:ml-auto sm:w-auto">
          {hasResults && (
            <span className="text-muted-foreground text-sm">
              {cards.length} {filters.grouped ? '部作品' : '条结果'}
            </span>
          )}
          {search && progress.length > 0 && (
            <SourceStatusBadge progress={progress} retrySource={search.retrySource} />
          )}
        </div>
      </div>

      {cards.length > 0 || (loading && !hasResults) ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 2xl:grid-cols-8">
          {cards.length
            ? cards.map(card => <DirectResultCard key={card.key} card={card} />)
            : Array.from({ length: SKELETON_COUNT }).map((_, index) => <ResultSkeleton key={index} />)}
        </div>
      ) : hasResults && filtered ? (
        <ContentState compact icon={SearchX} title="已加载的结果中没有符合条件的作品">
          <Button variant="outline" size="sm" onClick={() => setFilters({ ...filters, source: '', year: '' })}>
            清空筛选
          </Button>
        </ContentState>
      ) : !progress.length ? (
        <VideoSourceEmpty compact />
      ) : hasFailures ? (
        <ContentState
          compact
          error
          icon={CloudOff}
          title={progress.every(entry => canRetry(entry.status)) ? '视频源请求失败' : '暂未找到匹配影片'}
          description="有视频源未能返回结果，可在源状态中单独重试。"
        >
          <Button variant="outline" onClick={() => {
            for (const entry of progress) {
              if (canRetry(entry.status)) search?.retrySource(entry.source.id)
            }
          }}>重试异常源</Button>
        </ContentState>
      ) : (
        <ContentState compact icon={SearchX} title="未找到相关影片" description="换个关键词试试吧" />
      )}

      {hasResults && (
        <div ref={sentinelRef} className="text-muted-foreground flex justify-center py-8 text-sm">
          {loading ? (
            '等待更多源返回结果...'
          ) : !hasMore ? (
            hasFailures ? '可在源状态中重试异常源' : '已加载全部内容'
          ) : filtered ? (
            <Button variant="outline" size="sm" onClick={search?.loadMore}>加载更多结果</Button>
          ) : (
            '下滑加载更多'
          )}
        </div>
      )}
    </div>
  )
}
