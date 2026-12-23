import { useState, useEffect, useCallback } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import { motion, AnimatePresence } from 'framer-motion'
import { X } from 'lucide-react'
import { SearchHistoryDeleteButton } from '@/shared/components/common/SearchHistoryDeleteButton'
import { useDocumentTitle, useSearchHistory } from '@/shared/hooks'
import { useTmdbEnabled } from '@/shared/hooks/useTmdbMode'
import { useTmdbNowPlaying } from '@/shared/hooks/useTmdb'
import { useSearchStore } from '@/shared/store/searchStore'
import { OkiLogo } from '@/shared/components/icons'
import { normalizeSearchMode } from '../lib/searchMode'

import {
  SearchModeToggle,
  SearchHubInput,
  SearchTrending,
  SearchTmdbSection,
  SearchDirectSection,
  type SearchMode,
} from '../components'

/**
 * SearchHubView - 搜索中心视图
 * 支持两种搜索模式：智能检索（TMDB）和直连搜索（多源聚合）
 */
export default function SearchHubView() {
  const [searchParams, setSearchParams] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const query = searchParams.get('q') || ''
  const modeParam = searchParams.get('mode')
  const tmdbEnabled = useTmdbEnabled()

  // 搜索模式状态 - 直接从 URL 获取，作为 Single Source of Truth
  const mode: SearchMode = normalizeSearchMode(modeParam, tmdbEnabled)
  const defaultMode = tmdbEnabled ? 'tmdb' : 'direct'

  const [isDirectCentered, setIsDirectCentered] = useState(false)

  // 延迟应用居中样式，等待大家都在搜出现后再下滑
  useEffect(() => {
    const shouldBeCentered = mode === 'direct' && !query
    if (shouldBeCentered) {
      const timer = setTimeout(() => setIsDirectCentered(true), 400)
      return () => clearTimeout(timer)
    } else {
      setIsDirectCentered(false)
    }
  }, [mode, query])

  // 搜索历史写入收敛到显式搜索动作，避免 URL 被动同步导致冗余写入
  const { addSearchHistoryItem } = useSearchStore()
  const { searchHistory, removeSearchHistoryItem, clearSearchHistory } = useSearchHistory()

  // 归一化 URL 中的 mode，避免非法值污染后续行为
  // 仅在 /search 是活跃路由时执行：AnimatePresence 退场动画期间本视图仍挂载，
  // 会读到新路由的无参 search，若不守卫会重触发本 effect，把 mode 参数
  // 带到或劫持其他路由（如 /history?mode=direct）；显式 /search 目标防 startTransition 下相对导航串页
  useEffect(() => {
    if (location.pathname !== '/search') return
    if (modeParam === 'tmdb' || modeParam === 'direct') return

    const search = new URLSearchParams(location.search)
    search.set('mode', defaultMode)
    navigate(`/search?${search}`, { replace: true })
  }, [location.pathname, location.search, modeParam, defaultMode, navigate])

  // Trending Hook（仅 TMDB 模式可用时调用）
  const { trending, loading: tmdbLoading } = useTmdbNowPlaying(tmdbEnabled && mode === 'direct' && !query)

  // 动态更新页面标题
  useDocumentTitle(query ? `${query} - 搜索` : '搜索中心')

  // 处理模式切换
  const handleModeChange = useCallback(
    (newMode: SearchMode) => {
      setSearchParams(prev => {
        const params = new URLSearchParams(prev)
        params.set('mode', newMode)
        return params
      })
    },
    [setSearchParams],
  )

  // 处理搜索
  const handleSearch = useCallback(
    (searchQuery: string) => {
      const normalizedQuery = searchQuery.trim().replace(/\s+/g, ' ')
      if (!normalizedQuery) return

      addSearchHistoryItem(normalizedQuery)

      // 更新 URL
      setSearchParams(prev => {
        const params = new URLSearchParams(prev)
        params.set('q', normalizedQuery)
        params.set('mode', mode)
        return params
      })
    },
    [addSearchHistoryItem, mode, setSearchParams],
  )

  // 处理清除搜索
  const handleClear = useCallback(() => {
    setSearchParams(prev => {
      const params = new URLSearchParams(prev)
      params.delete('q')
      return params
    })
  }, [setSearchParams])

  return (
    <div
      className={`flex flex-col gap-4 p-2 pb-8 motion-reduce:transition-none md:gap-6 md:p-4 md:pb-8 ${isDirectCentered ? 'min-h-[60vh] justify-center' : ''}`}
    >
      {/* 搜索区域 */}
      <motion.div
        layout
        className="group/search flex w-full flex-col items-center gap-4"
        transition={{ type: 'spring', stiffness: 300, damping: 30 }}
      >
        {/* 品牌标识 - 无搜索内容时显示 */}
        <AnimatePresence>
          {!query && (
            <motion.div
              layout
              className="flex flex-col items-center gap-2"
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.2 }}
            >
              <OkiLogo size={56} />
              <span className="text-muted-foreground text-sm tracking-wide">发现你的下一部好剧</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* 模式切换 - 仅 TMDB 可用时显示 */}
        {tmdbEnabled && (
          <motion.div layout>
            <SearchModeToggle mode={mode} onChange={handleModeChange} />
          </motion.div>
        )}

        {/* 搜索框 */}
        <motion.div layout className="flex w-full justify-center">
          <SearchHubInput
            initialQuery={query}
            onSearch={handleSearch}
            onClear={handleClear}
            hideHistoryDropdown={!tmdbEnabled}
          />
        </motion.div>

        {/* 兼容模式下搜索历史徽标 */}
        <AnimatePresence mode="popLayout">
          {!tmdbEnabled && !query && searchHistory.length > 0 && (
            <motion.div
              layout
              className="group-has-[[data-suggestions-open]]/search:invisible flex w-full max-w-3xl flex-col gap-2"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.2 }}
            >
              <div className="flex items-center justify-between px-1">
                <span className="text-muted-foreground text-xs">最近搜索</span>
                <button
                  type="button"
                  className="text-muted-foreground hover:text-foreground text-xs transition-colors"
                  onClick={clearSearchHistory}
                >
                  清除
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {searchHistory.map(item => (
                  <div
                    key={item.id}
                    className="bg-secondary hover:bg-border dark:hover:bg-accent text-secondary-foreground group inline-flex items-center gap-1 rounded-full pr-1 pl-3 text-sm transition-colors"
                  >
                    <button type="button" className="focus-visible:ring-ring h-11 max-w-[10rem] truncate rounded-sm text-left outline-none focus-visible:ring-2 md:h-8" onClick={() => handleSearch(item.content)}>
                      {item.content}
                    </button>
                    <SearchHistoryDeleteButton content={item.content} className="rounded-full" onDelete={() => removeSearchHistoryItem(item.id)}>
                      <X size={12} />
                    </SearchHistoryDeleteButton>
                  </div>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* 大家都在搜 - 仅 TMDB 可用时显示 */}
        <AnimatePresence mode="popLayout">
          {tmdbEnabled && mode === 'direct' && !query && (
            <SearchTrending
              trending={trending}
              onSearch={handleSearch}
              isLoading={tmdbLoading.trending}
            />
          )}
        </AnimatePresence>
      </motion.div>

      {/* 结果区域 - 根据模式渲染不同组件 */}
      <div className="flex w-full flex-col gap-6">
        <AnimatePresence mode="wait">
          {mode === 'tmdb' ? (
            <SearchTmdbSection key="tmdb" query={query} />
          ) : (
            <SearchDirectSection key="direct" query={query} />
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}
