import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { Input } from '@/shared/components/ui/input'

interface BrowsePaginationProps {
  page: number
  totalPages: number
  empty: boolean
  onChange: (page: number) => void
}

export function BrowsePagination({ page, totalPages, empty, onChange }: BrowsePaginationProps) {
  const hasNext = !empty && (!totalPages || page < totalPages)
  if (page === 1 && !hasNext) return null

  return (
    <nav
      aria-label="影片分页"
      className="flex flex-wrap items-center justify-center gap-2 pt-4 pb-14 sm:gap-4 sm:pb-4"
    >
      <Button
        aria-label="上一页"
        variant="outline"
        disabled={page === 1}
        onClick={() => onChange(page - 1)}
      >
        <ChevronLeft /> <span className="hidden sm:inline">上一页</span>
      </Button>
      <form
        key={page}
        className="text-muted-foreground flex items-center gap-2 text-sm tabular-nums"
        onSubmit={event => {
          event.preventDefault()
          const value = Number(new FormData(event.currentTarget).get('page'))
          if (value !== page) onChange(value)
        }}
      >
        <Input
          name="page"
          aria-label="页码"
          type="number"
          min={1}
          max={totalPages || Number.MAX_SAFE_INTEGER}
          required
          inputMode="numeric"
          enterKeyHint="go"
          defaultValue={page}
          onFocus={event => event.currentTarget.select()}
          className="text-foreground w-16 [appearance:textfield] px-1 text-center [&::-webkit-inner-spin-button]:appearance-none"
        />
        {totalPages > 0 && <span>/ {totalPages}</span>}
        <Button type="submit" variant="ghost" size="sm">
          跳转
        </Button>
      </form>
      <Button
        aria-label="下一页"
        variant="outline"
        disabled={!hasNext}
        onClick={() => onChange(page + 1)}
      >
        <span className="hidden sm:inline">下一页</span> <ChevronRight />
      </Button>
    </nav>
  )
}
