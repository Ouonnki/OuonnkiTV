import { useEffect, useRef } from 'react'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router'
import { Clapperboard, ListVideo, RefreshCw } from 'lucide-react'
import { MediaPosterCard } from '@/shared/components/common'
import { Button } from '@/shared/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/components/ui/select'
import { Skeleton } from '@/shared/components/ui/skeleton'
import { useCmsVideoList } from '@/shared/hooks/useCmsCore'
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle'
import { buildBrowsePath, buildCmsPlayPath } from '@/shared/lib/routes'
import { useApiStore } from '@/shared/store/apiStore'
import { PinHomeSection } from '@/features/home/components/PinHomeSection'
import { BrowsePagination } from '../components/BrowsePagination'
import { CategoryFilter } from '../components/CategoryFilter'
import { BROWSE_PAGE_SIZE, resolveBrowseSelection } from '../lib/selection'

const gridClass = 'grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-4 lg:grid-cols-6 2xl:grid-cols-8'

export default function SourceBrowserView() {
  const videoAPIs = useApiStore(state => state.videoAPIs)
  const [params] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const container = useRef<HTMLDivElement>(null)
  const { sources, source, categoryId, page } = resolveBrowseSelection(videoAPIs, params)
  // 退场动画时仍能读到下个页面的地址，避免此时重发请求或改写目标路由。
  const active = /^\/browse\/*$/i.test(location.pathname)
  const { items, categories, pagination, loading, error, retry } = useCmsVideoList(
    active && source ? source : null,
    { page, pageSize: BROWSE_PAGE_SIZE, categoryId, includeCategories: true },
  )
  useDocumentTitle(source ? `${source.name} - 源浏览器` : '源浏览器')

  useEffect(() => {
    container.current?.closest('[data-slot="scroll-area-viewport"]')?.scrollTo({ top: 0 })
  }, [source?.id, categoryId, page])

  if (!active) return null
  if (!source) {
    return (
      <div className="flex flex-col items-center gap-4 px-4 py-20 text-center">
        <ListVideo className="text-muted-foreground size-10" />
        <h1 className="text-lg font-semibold">暂无可用视频源</h1>
        <p className="text-muted-foreground text-sm">添加或启用视频源后，就能在这里浏览影片。</p>
        <Button asChild variant="outline">
          <Link to="/settings/source">管理视频源</Link>
        </Button>
      </div>
    )
  }

  const totalPages = pagination?.totalPages ?? 0
  const totalResults = pagination?.totalResults ?? 0
  const category = categories?.find(entry => entry.id === categoryId)
  const path = buildBrowsePath(
    source.id,
    categoryId,
    totalPages ? Math.min(page, totalPages) : page,
  )
  if (location.pathname + location.search !== path) return <Navigate to={path} replace />

  return (
    <div ref={container} className="space-y-5 px-1 py-2 sm:px-4 sm:py-3">
      <header className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="shrink-0 text-lg font-semibold sm:text-xl">源浏览器</h1>
          <Select value={source.id} onValueChange={id => navigate(buildBrowsePath(id))}>
            <SelectTrigger aria-label="视频源" className="ml-auto max-w-56 min-w-0 sm:ml-1">
              <ListVideo />
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" align="end" className="max-w-[85vw] sm:max-w-sm">
              {sources.map(item => (
                <SelectItem key={item.id} value={item.id}>
                  <span className="truncate">{item.name}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {category && (
            <PinHomeSection section={{
              kind: 'cms',
              sourceId: source.id,
              categoryId: category.id,
              title: `${source.name} · ${category.name}`,
            }} />
          )}
          {totalResults > 0 && (
            <span className="text-muted-foreground ml-auto hidden text-sm sm:block">
              共 {totalResults.toLocaleString()} 部
            </span>
          )}
        </div>
        <CategoryFilter
          key={source.id}
          categories={categories}
          categoryId={categoryId}
          onChange={id => navigate(buildBrowsePath(source.id, id))}
        />
      </header>

      {loading ? (
        <div className={gridClass} role="status" aria-label="正在加载影片">
          {Array.from({ length: BROWSE_PAGE_SIZE }, (_, index) => (
            <div key={index} className="space-y-2">
              <Skeleton className="aspect-2/3 rounded-lg" />
              <Skeleton className="h-4 w-3/4" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="flex flex-col items-center gap-4 py-16" role="alert">
          <p className="text-muted-foreground text-sm">加载失败，请重试或切换视频源</p>
          <Button variant="outline" onClick={retry}>
            <RefreshCw /> 重试
          </Button>
        </div>
      ) : (
        <>
          {items.length > 0 ? (
            <div className={gridClass}>
              {items.map(item => (
                <MediaPosterCard
                  key={item.vod_id}
                  to={buildCmsPlayPath(source.id, item.vod_id)}
                  posterUrl={item.vod_pic}
                  title={item.vod_name}
                  year={item.vod_year}
                  topRightLabel={item.vod_remarks}
                />
              ))}
            </div>
          ) : (
            <div
              role="status"
              className="text-muted-foreground flex flex-col items-center gap-3 py-16"
            >
              <Clapperboard className="size-10" />
              <p className="text-sm">{page > 1 ? '本页暂无影片' : '暂无影片'}</p>
            </div>
          )}
          <BrowsePagination
            page={page}
            totalPages={totalPages}
            empty={!items.length}
            onChange={next => navigate(buildBrowsePath(source.id, categoryId, next))}
          />
        </>
      )}
    </div>
  )
}
