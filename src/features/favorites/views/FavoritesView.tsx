import { useState, useMemo, useCallback } from 'react'
import { toast } from 'sonner'
import { Button } from '@/shared/components/ui/button'
import { StatusTabs } from '../components/StatusTabs'
import { FavoritesSortControl } from '../components/FavoritesSortControl'
import { FavoritesGrid } from '../components/ui/favoritesGrid'
import { ManagementPanel } from '../components/ManagementPanel'
import { useFavorites } from '../hooks/useFavorites'
import { usePortalToSidebarInset } from '@/shared/hooks/usePortalToSidebarInset'
import { useTmdbEnabled } from '@/shared/hooks/useTmdbMode'
import { FavoriteWatchStatus } from '../types/favorites'
import { Link } from 'react-router'
import { ContentState } from '@/shared/components/common/ContentState'
import { useSeriesUpdates, useWatching } from '@/features/history/hooks/useSeriesUpdates'
import { Heart, RefreshCw } from 'lucide-react'
import {
  DEFAULT_FAVORITE_SORT_VALUE,
  FAVORITE_SORT_OPTIONS,
  type FavoriteSortValue,
} from '../constants/sort'

/**
 * FavoritesView - 收藏页面
 * 支持按状态分类展示、多选编辑、批量删除
 */
export default function FavoritesView() {
  const {
    filteredFavorites,
    filterOptions,
    stats,
    removeFavorite,
    removeFavorites,
    setFilter,
    updateWatchStatus,
    setSelectedIds: setStoreSelectedIds,
  } = useFavorites()

  const { SidebarInsetPortal } = usePortalToSidebarInset()

  const [activeTab, setActiveTab] = useState<FavoriteWatchStatus | 'all'>('all')
  const [selectionMode, setSelectionMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())

  const activeSortValue = useMemo<FavoriteSortValue>(() => {
    const currentSortBy = filterOptions.sortBy || 'addedAt'
    const currentSortOrder = filterOptions.sortOrder || 'desc'

    const matchedOption = FAVORITE_SORT_OPTIONS.find(
      option => option.sortBy === currentSortBy && option.sortOrder === currentSortOrder,
    )

    return matchedOption?.value || DEFAULT_FAVORITE_SORT_VALUE
  }, [filterOptions.sortBy, filterOptions.sortOrder])

  const tmdbEnabled = useTmdbEnabled()
  const { targets, refresh } = useWatching()
  const refreshing = useSeriesUpdates(state =>
    [...targets.values()].some(target => state.updates[target.key]?.loading),
  )

  // 当前显示的收藏列表（根据 TMDB 模式和状态标签筛选）
  const displayFavorites = useMemo(() => {
    let list = filteredFavorites
    if (!tmdbEnabled) {
      list = list.filter(f => f.sourceType !== 'tmdb')
    }
    if (activeTab !== 'all') {
      list = list.filter(f => f.watchStatus === activeTab)
    }
    return list
  }, [filteredFavorites, activeTab, tmdbEnabled])

  // 清空当前 tab 的所有收藏
  const handleClearAll = useCallback(() => {
    const currentTabIds = displayFavorites.map(f => f.id)
    removeFavorites(currentTabIds)
    setSelectedIds(new Set())
    setStoreSelectedIds(new Set())
    setSelectionMode(false)
    toast.success(`已清空 ${currentTabIds.length} 个收藏`)
  }, [displayFavorites, removeFavorites, setStoreSelectedIds])

  // 切换状态标签
  const handleTabChange = useCallback(
    (status: FavoriteWatchStatus | 'all') => {
      setActiveTab(status)
      setSelectedIds(new Set())
      setStoreSelectedIds(new Set())
    },
    [setStoreSelectedIds],
  )

  // 切换排序方案
  const handleSortChange = useCallback(
    (value: FavoriteSortValue) => {
      const nextSortOption = FAVORITE_SORT_OPTIONS.find(option => option.value === value)
      if (!nextSortOption) return

      setFilter({
        sortBy: nextSortOption.sortBy,
        sortOrder: nextSortOption.sortOrder,
      })
    },
    [setFilter],
  )

  // 进入/退出多选模式
  const toggleSelectionMode = useCallback(() => {
    setSelectionMode(prev => !prev)
    setSelectedIds(new Set())
    setStoreSelectedIds(new Set())
  }, [setStoreSelectedIds])

  // 全选当前 tab 下的项目
  const handleSelectAll = useCallback(() => {
    const currentTabIds = new Set(displayFavorites.map(f => f.id))
    setSelectedIds(currentTabIds)
    setStoreSelectedIds(currentTabIds)
  }, [displayFavorites, setStoreSelectedIds])

  // 取消全选
  const handleDeselectAll = useCallback(() => {
    setSelectedIds(new Set())
    setStoreSelectedIds(new Set())
  }, [setStoreSelectedIds])

  // 批量删除
  const handleDeleteSelected = useCallback(() => {
    const idsToDelete = Array.from(selectedIds)
    removeFavorites(idsToDelete)
    setSelectedIds(new Set())
    setStoreSelectedIds(new Set())
    setSelectionMode(false)
    toast.success(`已删除 ${idsToDelete.length} 个收藏`)
  }, [selectedIds, removeFavorites, setStoreSelectedIds])

  const hasContent = displayFavorites.length > 0
  const isAllSelected = selectedIds.size === displayFavorites.length && displayFavorites.length > 0

  return (
    <div className={`min-h-full ${selectionMode ? 'pb-44 md:pb-24' : ''}`}>
      {/* 页面头部 */}
      <header className="border-border bg-sidebar sticky top-0 z-20 border-b backdrop-blur-md">
        <div className="px-4 py-1.5 md:py-2">
          <div className="flex flex-wrap items-center gap-1.5 md:gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-base font-bold md:text-lg">收藏</h1>
                {stats.total > 0 && (
                  <span className="text-muted-foreground shrink-0 text-xs md:text-sm">
                    共 <span className="text-primary font-medium">{stats.total}</span> 项
                  </span>
                )}
              </div>
            </div>
            <div className="order-3 w-full md:order-none md:ml-auto md:flex md:w-auto md:justify-end">
              <StatusTabs
                currentStatus={activeTab}
                onStatusChange={handleTabChange}
                stats={stats}
              />
            </div>
            <Button
              variant={selectionMode ? 'ghost' : 'outline'}
              size="sm"
              className="h-11 min-w-11 px-3 md:h-8"
              disabled={!hasContent && !selectionMode}
              onClick={toggleSelectionMode}
            >
              {selectionMode ? '完成' : '编辑'}
            </Button>
          </div>
        </div>
      </header>

      {/* 主内容区域 */}
      <main className="px-4 py-6">
        {hasContent && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <FavoritesSortControl value={activeSortValue} onChange={handleSortChange} />
            {!selectionMode && displayFavorites.some(item => targets.has(item.id)) && (
              <Button variant="outline" size="sm" disabled={refreshing} onClick={() => refresh(true)}>
                <RefreshCw aria-hidden="true" className={refreshing ? 'size-4 animate-spin' : 'size-4'} />
                {refreshing ? '检查中…' : '刷新在看'}
              </Button>
            )}
          </div>
        )}
        {!hasContent ? (
          <ContentState
            icon={Heart}
            title={activeTab === 'all'
              ? '暂无收藏内容'
              : activeTab === FavoriteWatchStatus.NOT_WATCHED
                ? '暂无未观看的内容'
                : activeTab === FavoriteWatchStatus.WATCHING
                  ? '暂无正在看的内容'
                  : '暂无已看完的内容'}
            description={activeTab === 'all' ? '在影片详情或播放页点一下收藏，就能在这里找到它。' : undefined}
          >
            {activeTab === 'all' ? (
              <Button asChild variant="outline"><Link to="/search">去找影片</Link></Button>
            ) : (
              <Button variant="outline" onClick={() => handleTabChange('all')}>查看全部收藏</Button>
            )}
          </ContentState>
        ) : (
          <FavoritesGrid
            favorites={displayFavorites}
            watching={targets}
            selectedIds={selectedIds}
            onSelectionChange={selected => {
              setSelectedIds(selected)
              setStoreSelectedIds(selected)
            }}
            selectionMode={selectionMode}
            onUpdateWatchStatus={updateWatchStatus}
            onRemoveFavorite={removeFavorite}
          />
        )}
      </main>

      {/* 管理面板 - 通过 Portal 传送到 SidebarInset 层级 */}
      {hasContent && (
        <SidebarInsetPortal>
          <ManagementPanel
            isOpen={selectionMode}
            selectedCount={selectedIds.size}
            totalCount={displayFavorites.length}
            isAllSelected={isAllSelected}
            onExit={toggleSelectionMode}
            onSelectAll={handleSelectAll}
            onDeselectAll={handleDeselectAll}
            onClearAll={handleClearAll}
            onDeleteSelected={handleDeleteSelected}
          />
        </SidebarInsetPortal>
      )}
    </div>
  )
}
