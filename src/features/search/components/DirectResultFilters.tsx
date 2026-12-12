import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/components/ui/select'
import { cn } from '@/shared/lib/utils'
import type { DirectFilters } from '../lib/directResults'

interface Props {
  sources: Map<string, string>
  years: string[]
  value: DirectFilters
  onChange: (next: DirectFilters) => void
}

export function DirectResultFilters({ sources, years, value, onChange }: Props) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <div role="group" aria-label="展示方式" className="bg-muted flex rounded-full p-1">
        {[true, false].map(grouped => (
          <button
            key={String(grouped)}
            type="button"
            aria-pressed={value.grouped === grouped}
            onClick={() => onChange({ ...value, grouped })}
            className={cn(
              'focus-visible:ring-ring rounded-full px-3 py-1 text-xs font-medium focus-visible:ring-2',
              value.grouped === grouped
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {grouped ? '聚合' : '平铺'}
          </button>
        ))}
      </div>
      <Select
        value={value.source ? `id:${value.source}` : 'all'}
        onValueChange={next => onChange({ ...value, source: next === 'all' ? '' : next.slice(3) })}
      >
        <SelectTrigger
          size="sm"
          aria-label="按来源筛选"
          className="max-w-36 text-xs [&>span]:truncate"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">全部来源</SelectItem>
          {[...sources].map(([id, name]) => (
            <SelectItem key={id} value={`id:${id}`}>
              <span className="block max-w-48 truncate">{name}</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select
        value={value.year || 'all'}
        onValueChange={next => onChange({ ...value, year: next === 'all' ? '' : next })}
      >
        <SelectTrigger size="sm" aria-label="按年份筛选" className="text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">全部年份</SelectItem>
          {years.map(year => (
            <SelectItem key={year} value={year}>
              {year}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
