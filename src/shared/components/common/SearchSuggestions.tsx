import { Search } from 'lucide-react'
import type { SearchSuggestion } from '@/shared/hooks/useSearchSuggestions'

interface SearchSuggestionsProps {
  items: SearchSuggestion[]
  loading: boolean
  onSelect: (title: string) => void
}

export function SearchSuggestions({ items, loading, onSelect }: SearchSuggestionsProps) {
  if (loading) {
    return <div className="text-muted-foreground px-3 py-4 text-center text-sm">搜索中...</div>
  }
  return items.map(item => (
    <button
      key={item.id}
      type="button"
      aria-label={`搜索建议 ${item.title}`}
      className="hover:bg-accent focus-visible:bg-accent flex w-full items-center rounded-lg px-3 py-2 text-left transition-colors"
      onClick={() => onSelect(item.title)}
    >
      <Search className="text-muted-foreground mr-3 size-4 shrink-0" />
      <span className="flex-1 truncate">{item.title}</span>
      <span className="text-muted-foreground ml-2 max-w-[35%] shrink-0 truncate text-xs">
        {item.label}
      </span>
    </button>
  ))
}
