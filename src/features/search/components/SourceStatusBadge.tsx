import { CaretDown } from '@phosphor-icons/react'
import { badgeVariants } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/components/ui/popover'
import { cn } from '@/shared/lib/utils'
import { canRetry, type SourceProgress } from '../hooks/directSearch.utils'

interface SourceStatusBadgeProps {
  progress: SourceProgress[]
  retrySource: (id: string) => void
}

const labels = { hit: '命中', empty: '无匹配', failed: '失败', timeout: '超时', pending: '查询中' }

export function SourceStatusBadge({ progress, retrySource }: SourceStatusBadgeProps) {
  const counts = { hit: 0, empty: 0, failed: 0, timeout: 0, pending: 0 }
  for (const { status } of progress) counts[status]++
  const completed = progress.length - counts.pending
  const errors = progress.filter(entry => canRetry(entry.status))
  const summary = (['hit', 'empty', 'failed', 'timeout'] as const).map(status => ({
    label: labels[status],
    count: counts[status],
  }))

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            badgeVariants({ variant: 'outline' }),
            'hover:bg-accent ml-auto shrink-0 cursor-pointer gap-1.5 py-1.5 font-medium',
          )}
          aria-label={`源状态，已完成 ${completed}/${progress.length} 个源`}
          title={summary.map(({ label, count }) => `${label} ${count}`).join(' · ')}
        >
          <span
            className={cn(
              'size-1.5 rounded-full',
              errors.length ? 'bg-destructive' : 'bg-primary',
              counts.pending > 0 && 'animate-pulse',
            )}
          />
          {completed}/{progress.length} 源
          {errors.length > 0 && <span className="text-muted-foreground">{errors.length} 异常</span>}
          <CaretDown size={12} aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label="视频源搜索状态"
        className="max-h-[min(60dvh,var(--radix-popover-content-available-height))] max-w-[calc(100vw-2rem)] overflow-y-auto p-3"
      >
        <div className="flex items-center justify-between text-sm">
          <span className="font-medium">源状态</span>
          <span className="text-muted-foreground text-xs">
            {counts.pending > 0 ? `${counts.pending} 个源查询中` : `共 ${progress.length} 个源`}
          </span>
        </div>
        <dl className="mt-3 grid grid-cols-4 gap-1 text-center" aria-live="polite">
          {summary.map(({ label, count }) => (
            <div key={label}>
              <dt className="text-muted-foreground text-xs">{label}</dt>
              <dd className="mt-0.5 font-medium tabular-nums">{count}</dd>
            </div>
          ))}
        </dl>
        {errors.length > 0 && (
          <ul className="mt-3 space-y-1 border-t pt-2">
            {errors.map(({ source, status, page }) => (
              <li key={source.id} className="flex items-center gap-2 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="truncate" title={source.name}>
                    {source.name}
                  </div>
                  <div className="text-muted-foreground text-xs">
                    第 {page} 页 · {labels[status]}
                  </div>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`重试${source.name}`}
                  onClick={() => retrySource(source.id)}
                >
                  重试
                </Button>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  )
}
