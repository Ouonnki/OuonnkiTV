import { History, Trash2 } from 'lucide-react'
import { Link } from 'react-router'
import { Button } from '@/shared/components/ui/button'
import { ContentState } from '@/shared/components/common/ContentState'
import { ViewingHistoryCard } from '@/shared/components/common'
import { useSettingStore } from '@/shared/store/settingStore'
import { Badge } from '@/shared/components/ui/badge'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/shared/components/ui/context-menu'
import type { ViewingHistoryItem } from '@/shared/types'
import {
  getHistoryItemKey,
  HISTORY_SECTION_BADGE_CLASS_MAP,
  HISTORY_SECTION_LABEL_MAP,
  HISTORY_SECTION_ORDER,
  type HistorySectionKey,
} from '../utils/history'

interface HistoryTimelineProps {
  hasHistory: boolean
  sectionedHistory: Record<HistorySectionKey, ViewingHistoryItem[]>
  selectedKeys: Set<string>
  selectionMode: boolean
  onToggleItemSelected: (item: ViewingHistoryItem) => void
  onEnableSelectionMode: () => void
  onRequestDeleteItem: (item: ViewingHistoryItem) => void
}

export function HistoryTimeline({
  hasHistory,
  sectionedHistory,
  selectedKeys,
  selectionMode,
  onToggleItemSelected,
  onEnableSelectionMode,
  onRequestDeleteItem,
}: HistoryTimelineProps) {
  const enabled = useSettingStore(state => state.playback.isViewingHistoryEnabled)
  return (
    <main className="relative px-3 py-6 sm:px-4">
      {hasHistory && (
        <div className="bg-border pointer-events-none absolute top-6 bottom-0 left-6 hidden w-px sm:block" />
      )}

      {!hasHistory ? (
        <ContentState
          icon={History}
          title="暂无观看历史"
          description={enabled ? '开始播放后，这里会显示看过的影片和播放进度。' : '观看记录已关闭，可在播放设置中开启。'}
        >
          <Button asChild variant="outline">
            <Link to={enabled ? '/search' : '/settings/playback'}>{enabled ? '去找影片' : '前往播放设置'}</Link>
          </Button>
        </ContentState>
      ) : (
        <div className="relative space-y-8 pb-6">
          {HISTORY_SECTION_ORDER.map(sectionKey => {
            const sectionItems = sectionedHistory[sectionKey]
            if (sectionItems.length === 0) return null

            return (
              <section key={sectionKey} className="relative pl-0 sm:pl-6">
                <div className="bg-primary absolute top-1.5 left-[5px] hidden size-[6px] rounded-full sm:block" />

                <div className="mb-4">
                  <div className="flex items-end justify-between sm:hidden">
                    <span className="text-muted-foreground text-base font-semibold">
                      {HISTORY_SECTION_LABEL_MAP[sectionKey]}
                    </span>
                    <span className="text-muted-foreground text-xs">{sectionItems.length} 项</span>
                  </div>

                  <div className="hidden items-center gap-2 sm:flex">
                    <Badge variant="secondary" className={HISTORY_SECTION_BADGE_CLASS_MAP[sectionKey]}>
                      {HISTORY_SECTION_LABEL_MAP[sectionKey]}
                    </Badge>
                    <span className="text-muted-foreground text-sm">{sectionItems.length} 项</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                  {sectionItems.map(item => {
                    const itemKey = getHistoryItemKey(item)
                    const selected = selectedKeys.has(itemKey)

                    return (
                      <ContextMenu key={itemKey}>
                        <ContextMenuTrigger asChild>
                          <div>
                            <ViewingHistoryCard
                              item={item}
                              mobileListLayout
                              selectionMode={selectionMode}
                              selected={selected}
                              onToggleSelect={onToggleItemSelected}
                            />
                          </div>
                        </ContextMenuTrigger>

                        <ContextMenuContent>
                          <ContextMenuItem
                            onClick={() => {
                              if (!selectionMode) {
                                onEnableSelectionMode()
                              }
                              onToggleItemSelected(item)
                            }}
                          >
                            {selected ? '取消选中' : '选中此项'}
                          </ContextMenuItem>

                          <ContextMenuSeparator />

                          <ContextMenuItem variant="destructive" onClick={() => onRequestDeleteItem(item)}>
                            <Trash2 className="mr-2 size-4" />
                            删除记录
                          </ContextMenuItem>
                        </ContextMenuContent>
                      </ContextMenu>
                    )
                  })}
                </div>
              </section>
            )
          })}
        </div>
      )}
    </main>
  )
}
