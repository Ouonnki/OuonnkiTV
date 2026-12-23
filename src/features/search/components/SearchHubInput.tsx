import { Search, X } from 'lucide-react'
import { Input } from '@/shared/components/ui/input'
import { Button } from '@/shared/components/ui/button'
import { Popover, PopoverContent, PopoverAnchor } from '@/shared/components/ui/popover'
import { ScrollArea } from '@/shared/components/ui/scroll-area'
import { SearchSuggestions } from '@/shared/components/common/SearchSuggestions'
import { useSearchDropdown } from '@/shared/hooks/useSearchDropdown'

interface SearchHubInputProps {
  initialQuery: string
  onSearch: (query: string) => void
  onClear?: () => void
  /** 直连模式的历史记录在输入框下方单独展示。 */
  hideHistoryDropdown?: boolean
  className?: string
}

export function SearchHubInput({
  initialQuery,
  onSearch,
  onClear,
  hideHistoryDropdown,
  className,
}: SearchHubInputProps) {
  const dropdown = useSearchDropdown(initialQuery, onSearch, hideHistoryDropdown)
  const { value } = dropdown.inputProps

  return (
    <div
      ref={dropdown.comboRef}
      className={`w-full max-w-3xl ${className ?? ''}`}
      data-suggestions-open={dropdown.expanded || undefined}
      onBlur={dropdown.onBlur}
    >
      <Popover open={dropdown.expanded}>
        <PopoverAnchor asChild>
          <div className="search-field relative flex w-full rounded-full">
            <Search aria-hidden className="text-muted-foreground absolute top-1/2 left-3 -translate-y-1/2" size={18} />
            <Input
              ref={dropdown.inputRef}
              {...dropdown.inputProps}
              aria-label="搜索电影或剧集"
              placeholder="搜索电影、剧集..."
              className="h-11 rounded-full rounded-r-none pr-12 pl-10 text-base focus-visible:ring-2"
            />
            {value.length > 0 && (
              <button
                type="button"
                aria-label="清除搜索词"
                onClick={() => {
                  dropdown.clear()
                  onClear?.()
                }}
                className="text-muted-foreground hover:text-foreground focus-visible:ring-ring absolute top-1/2 right-20 flex size-11 -translate-y-1/2 items-center justify-center rounded-full outline-none focus-visible:ring-2"
              >
                <X size={16} />
              </button>
            )}
            <Button
              disabled={!value.trim()}
              aria-label="搜索"
              className="h-11 w-20 rounded-full rounded-l-none bg-border hover:bg-accent"
              onClick={() => dropdown.submit(value)}
            >
              <Search className="text-primary" size={20} />
            </Button>
          </div>
        </PopoverAnchor>
        <PopoverContent
          ref={dropdown.popoverRef}
          className="w-[var(--radix-popover-trigger-width)] p-0"
          align="start"
          sideOffset={8}
          onOpenAutoFocus={event => event.preventDefault()}
        >
          <ScrollArea className="max-h-[min(20rem,var(--radix-popover-content-available-height))] px-3 py-1">
            <SearchSuggestions {...dropdown.listProps} />
          </ScrollArea>
        </PopoverContent>
      </Popover>
    </div>
  )
}
