import { useLayoutEffect, useRef } from 'react'
import { History, Search } from 'lucide-react'
import type { SearchSuggestion } from '@/shared/hooks/useSearchSuggestions'
import type { SearchHistoryItem } from '@/shared/types'
import { SearchHistoryDeleteButton } from './SearchHistoryDeleteButton'

interface SearchSuggestionsProps {
  items: (SearchSuggestion | SearchHistoryItem)[]
  loading: boolean
  onSelect: (title: string) => void
  onDelete: (id: string) => void
  listboxId: string
  activeId?: string
}

export function SearchSuggestions({
  items,
  loading,
  onSelect,
  onDelete,
  listboxId,
  activeId,
}: SearchSuggestionsProps) {
  const activeRef = useRef<HTMLDivElement>(null)
  // Popover 的 Portal 晚于输入框挂载，等列表布局完成再滚动。
  useLayoutEffect(() => {
    if (!activeId) return
    const frame = requestAnimationFrame(() => activeRef.current?.scrollIntoView({ block: 'nearest' }))
    return () => cancelAnimationFrame(frame)
  }, [activeId, items.length])

  if (loading) {
    return <div role="status" className="text-muted-foreground px-3 py-4 text-center text-sm">搜索中…</div>
  }
  const history = items.length > 0 && 'content' in items[0]
  return (
    <div
      id={listboxId}
      role="listbox"
      aria-label={history ? '最近搜索' : '搜索建议'}
      aria-keyshortcuts={history ? 'Delete' : undefined}
    >
      {history && (
        <div role="presentation" className="text-muted-foreground px-3 py-2 text-xs">最近搜索</div>
      )}
      {items.map((item, index) => {
        const id = `${listboxId}-${index}`
        const recent = 'content' in item
        const title = recent ? item.content : item.title
        const Icon = recent ? History : Search
        return (
          <div key={item.id} className="group relative" role="presentation">
            <div
              ref={activeId === id ? activeRef : undefined}
              id={id}
              role="option"
              aria-label={recent ? title : `搜索建议 ${title}`}
              aria-selected={activeId === id}
              tabIndex={-1}
              className="hover:bg-accent aria-selected:bg-accent flex cursor-pointer items-center rounded-md px-3 py-2 transition-colors motion-reduce:transition-none max-md:min-h-11"
              onMouseDown={event => event.preventDefault()}
              onClick={() => onSelect(title)}
            >
              <Icon aria-hidden className="text-muted-foreground mr-3 size-4 shrink-0" />
              <span className={`min-w-0 flex-1 truncate ${recent ? 'pr-10' : ''}`}>{title}</span>
              {!recent && (
                <span className="text-muted-foreground ml-2 max-w-[35%] shrink-0 truncate text-xs">
                  {item.label}
                </span>
              )}
            </div>
            {recent && (
              <SearchHistoryDeleteButton
                content={title}
                className="absolute top-1/2 right-1 -translate-y-1/2"
                onDelete={() => onDelete(item.id)}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}
