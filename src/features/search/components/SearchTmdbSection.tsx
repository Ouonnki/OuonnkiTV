import { useEffect, useState, useCallback } from 'react'
import { motion } from 'framer-motion'
import { CloudOff } from 'lucide-react'
import { Link } from 'react-router'
import { ContentState } from '@/shared/components/common/ContentState'
import { Button } from '@/shared/components/ui/button'
import { useTmdbSearch, useTmdbGenres, useTmdbDiscover } from '@/shared/hooks/useTmdb'
import { useTmdbStore } from '@/shared/store/tmdbStore'
import { CategoryFilterSection } from './CategoryFilterSection'
import { SearchResultsGrid } from './SearchResultsGrid'
import { useInfiniteScroll } from '@/shared/hooks/useInfiniteScroll'
import { PinHomeSection } from '@/features/home/components/PinHomeSection'
import { filterTitle } from '@/shared/lib/homeSections'

interface SearchTmdbSectionProps {
  query: string
}

export function SearchTmdbSection({ query }: SearchTmdbSectionProps) {
  const failed = useTmdbStore(state => query ? state.failed.search : state.failed.discover)

  const {
    search: tmdbSearch,
    filteredResults: tmdbFilteredResults,
    filterOptions,
    loading: tmdbLoading,
    pagination: tmdbPagination,
    setFilter,
    clearFilter,
  } = useTmdbSearch()

  const { movieGenres, tvGenres, loading: isFiltersLoading } = useTmdbGenres()

  const {
    results: discoverResults,
    loading: discoverLoading,
    pagination: discoverPagination,
    fetchDiscover,
  } = useTmdbDiscover()

  const countries = useTmdbStore(s => s.availableFilterOptions.countries)
  const years = useTmdbStore(s => s.availableFilterOptions.years)

  // 搜索模式下加载新查询时，需要清空旧结果避免显示旧数据
  const [isSearchingNewQuery, setIsSearchingNewQuery] = useState(false)
  // Discover 模式下筛选条件变化时显示骨架屏
  const [isDiscoverFiltering, setIsDiscoverFiltering] = useState(false)

  // 筛选条件变化时重置分页并重新获取数据（Discover 模式）
  useEffect(() => {
    // 如果没有搜索词，重新获取 Discover 数据
    if (!query) {
      setIsDiscoverFiltering(true)
      fetchDiscover(1).then(() => {
        setIsDiscoverFiltering(false)
      })
    }
  }, [filterOptions, query, fetchDiscover])

  // 执行搜索 - 检测新查询
  useEffect(() => {
    if (query) {
      setIsSearchingNewQuery(true)
      tmdbSearch(query, 1).then(() => {
        setIsSearchingNewQuery(false)
      })
    }
  }, [query, tmdbSearch])

  // 判断当前是否有更多
  const pagination = query ? tmdbPagination : discoverPagination
  const hasMore = pagination.page < pagination.totalPages

  // 页码只取成功响应。失败时重试同一页，不跳页或丢弃已加载的海报。
  const loadPage = useCallback((page: number) =>
    query ? tmdbSearch(query, page) : fetchDiscover(page), [query, tmdbSearch, fetchDiscover])
  const handleLoadMore = useCallback(() => loadPage(pagination.page + 1), [loadPage, pagination.page])

  // 滚动加载
  const { sentinelRef } = useInfiniteScroll({
    hasMore,
    disabled: failed,
    isLoading: tmdbLoading || discoverLoading,
    onLoadMore: handleLoadMore,
  })

  return (
    <motion.div
      className="flex flex-col gap-6"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 20 }}
      transition={{ duration: 0.3 }}
    >
      {/* 分类筛选区域 */}
      <section>
        <CategoryFilterSection
          movieGenres={movieGenres}
          tvGenres={tvGenres}
          countries={countries}
          years={years}
          filterOptions={filterOptions}
          onFilterChange={setFilter}
          onClear={clearFilter}
          isLoading={isFiltersLoading}
        />
        {!query && !isFiltersLoading && (
          <div className="mt-2 flex justify-end">
            <PinHomeSection section={{
              kind: 'tmdb',
              title: filterTitle(filterOptions, [...movieGenres, ...tvGenres]),
              filters: filterOptions,
            }} />
          </div>
        )}
      </section>

      {/* 搜索结果区域 */}
      <section>
        {failed && !pagination.totalPages ? (
          <ContentState compact error icon={CloudOff} title="影片加载失败" description="请检查网络或 TMDB 设置后重试。">
            <Button variant="outline" onClick={() => loadPage(1)}>重试</Button>
            <Button variant="ghost" asChild><Link to="/settings/system">检查设置</Link></Button>
          </ContentState>
        ) : (
          <SearchResultsGrid
            mode="tmdb"
            tmdbResults={query ? tmdbFilteredResults : discoverResults}
            loading={query ? tmdbLoading : discoverLoading}
            totalResults={query ? tmdbPagination.totalResults : undefined}
            isSearchingNewQuery={query ? isSearchingNewQuery : isDiscoverFiltering}
            hasMore={hasMore}
            retryPage={failed ? handleLoadMore : undefined}
            sentinelRef={sentinelRef}
          />
        )}
      </section>
    </motion.div>
  )
}
