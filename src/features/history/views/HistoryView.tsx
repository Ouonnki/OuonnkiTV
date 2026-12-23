import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import { toast } from 'sonner'
import { SelectionToolbar } from '@/shared/components/common/SelectionToolbar'
import { useDocumentTitle } from '@/shared/hooks'
import { usePortalToSidebarInset } from '@/shared/hooks/usePortalToSidebarInset'
import { useViewingHistoryStore } from '@/shared/store'
import { useTmdbEnabled } from '@/shared/hooks/useTmdbMode'
import type { ViewingHistoryItem } from '@/shared/types'
import { HistoryDialogs, HistoryHeader, HistoryTimeline } from '../components'
import { getHistoryItemKey, groupHistoryBySection } from '../utils/history'

/**
 * HistoryView - 观看历史页面
 * 支持时间轴分区、批量删除、右键删除以及移动端/平板响应式布局
 */
export default function HistoryView() {
  const { viewingHistory, removeViewingHistoryItem, clearViewingHistory } = useViewingHistoryStore()
  const tmdbEnabled = useTmdbEnabled()
  const { SidebarInsetPortal } = usePortalToSidebarInset()
  const location = useLocation()
  // /continue-watching 是 /history 的别名路由，仅切换页面标题
  const pageTitle = location.pathname === '/continue-watching' ? '继续观看' : '观看历史'
  useDocumentTitle(pageTitle)

  const [selectionMode, setSelectionMode] = useState(false)
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set())
  const [pendingDeleteItem, setPendingDeleteItem] = useState<ViewingHistoryItem | null>(null)
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false)
  const [clearAllOpen, setClearAllOpen] = useState(false)
  const returnFocusRef = useRef<HTMLButtonElement>(null)

  const sortedHistory = useMemo(() => {
    const list = tmdbEnabled
      ? viewingHistory
      : viewingHistory.filter(item => item.recordType !== 'tmdb')
    return [...list].sort((a, b) => b.timestamp - a.timestamp)
  }, [viewingHistory, tmdbEnabled])
  const hasHistory = sortedHistory.length > 0

  const allItemKeys = useMemo(() => {
    return sortedHistory.map(getHistoryItemKey)
  }, [sortedHistory])

  const itemMap = useMemo(() => {
    return new Map(sortedHistory.map(item => [getHistoryItemKey(item), item]))
  }, [sortedHistory])

  const sectionedHistory = useMemo(() => {
    return groupHistoryBySection(sortedHistory)
  }, [sortedHistory])

  useEffect(() => {
    const validSet = new Set(allItemKeys)
    setSelectedKeys(previous => {
      const next = new Set([...previous].filter(key => validSet.has(key)))
      return next.size === previous.size ? previous : next
    })
  }, [allItemKeys])

  const isAllSelected = sortedHistory.length > 0 && selectedKeys.size === sortedHistory.length

  const toggleSelectionMode = useCallback(() => {
    setSelectionMode(previous => {
      const next = !previous
      if (!next) setSelectedKeys(new Set())
      return next
    })
  }, [])

  const enableSelectionMode = useCallback(() => {
    setSelectionMode(previous => {
      if (previous) return previous
      return true
    })
  }, [])

  const toggleItemSelected = useCallback((item: ViewingHistoryItem) => {
    const itemKey = getHistoryItemKey(item)
    setSelectedKeys(previous => {
      const next = new Set(previous)
      if (next.has(itemKey)) {
        next.delete(itemKey)
      } else {
        next.add(itemKey)
      }
      return next
    })
  }, [])

  const handleSelectAll = useCallback(() => {
    setSelectedKeys(new Set(allItemKeys))
  }, [allItemKeys])

  const handleDeselectAll = useCallback(() => {
    setSelectedKeys(new Set())
  }, [])

  const handleDeleteSingle = useCallback(
    (item: ViewingHistoryItem) => {
      removeViewingHistoryItem(item)
      setSelectedKeys(previous => {
        const next = new Set(previous)
        next.delete(getHistoryItemKey(item))
        return next
      })
      toast.success('已删除历史记录')
    },
    [removeViewingHistoryItem],
  )

  const handleDeleteSelected = useCallback(() => {
    let deletedCount = 0
    selectedKeys.forEach(itemKey => {
      const item = itemMap.get(itemKey)
      if (!item) return
      removeViewingHistoryItem(item)
      deletedCount += 1
    })

    setSelectedKeys(new Set())
    setSelectionMode(false)
    setBatchDeleteOpen(false)
    toast.success(`已删除 ${deletedCount} 条历史记录`)
  }, [itemMap, removeViewingHistoryItem, selectedKeys])

  const handleClearAll = useCallback(() => {
    clearViewingHistory()
    setSelectedKeys(new Set())
    setSelectionMode(false)
    setClearAllOpen(false)
    toast.success('已清空全部历史记录')
  }, [clearViewingHistory])

  return (
    <div className={`min-h-full ${selectionMode ? 'pb-44 md:pb-24' : ''}`}>
      <HistoryHeader
        totalCount={sortedHistory.length}
        hasHistory={hasHistory}
        selectionMode={selectionMode}
        onToggleSelectionMode={toggleSelectionMode}
        title={pageTitle}
      />

      <HistoryTimeline
        hasHistory={hasHistory}
        sectionedHistory={sectionedHistory}
        selectedKeys={selectedKeys}
        selectionMode={selectionMode}
        onToggleItemSelected={toggleItemSelected}
        onEnableSelectionMode={enableSelectionMode}
        onRequestDeleteItem={setPendingDeleteItem}
      />

      <SidebarInsetPortal>
        <SelectionToolbar
          isOpen={selectionMode}
          selectedCount={selectedKeys.size}
          totalCount={sortedHistory.length}
          isAllSelected={isAllSelected}
          onExit={toggleSelectionMode}
          onSelectAll={handleSelectAll}
          onDeselectAll={handleDeselectAll}
          onClearAll={event => {
            returnFocusRef.current = event?.currentTarget ?? null
            setClearAllOpen(true)
          }}
          onDeleteSelected={event => {
            returnFocusRef.current = event?.currentTarget ?? null
            setBatchDeleteOpen(true)
          }}
        />
      </SidebarInsetPortal>

      <HistoryDialogs
        returnFocusRef={returnFocusRef}
        pendingDeleteItem={pendingDeleteItem}
        batchDeleteOpen={batchDeleteOpen}
        clearAllOpen={clearAllOpen}
        selectedCount={selectedKeys.size}
        onPendingDeleteChange={setPendingDeleteItem}
        onBatchDeleteOpenChange={setBatchDeleteOpen}
        onClearAllOpenChange={setClearAllOpen}
        onDeleteSingle={handleDeleteSingle}
        onDeleteSelected={handleDeleteSelected}
        onClearAll={handleClearAll}
      />
    </div>
  )
}
