import { cn } from '@/shared/lib'
import { Loader2 } from 'lucide-react'
import { useHealthStore, type HealthStatus } from '@/shared/store/healthStore'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/shared/components/ui/tooltip'

interface HealthStatusIndicatorProps {
  sourceId: string
}

const STATUS_DOT_COLORS: Record<HealthStatus, string> = {
  idle: 'bg-[var(--settings-quiet)]',
  testing: '',
  online: 'bg-[var(--settings-success)]',
  offline: 'bg-destructive',
  timeout: 'bg-[var(--settings-warning)]',
  error: 'bg-destructive',
}

const STATUS_TEXT_COLORS: Record<HealthStatus, string> = {
  idle: 'text-muted-foreground',
  testing: 'text-muted-foreground',
  online: 'text-foreground',
  offline: 'text-destructive',
  timeout: 'text-[var(--settings-warning)]',
  error: 'text-destructive',
}

const STATUS_LABELS: Record<HealthStatus, string> = {
  idle: '未检测',
  testing: '检测中',
  online: '可用',
  offline: '离线',
  timeout: '超时',
  error: '错误',
}

function latencyDotColor(ms: number) {
  if (ms < 500) return 'bg-[var(--settings-success)]'
  if (ms < 1500) return 'bg-[var(--settings-highlight)]'
  return 'bg-destructive'
}

export default function HealthStatusIndicator({ sourceId }: HealthStatusIndicatorProps) {
  const result = useHealthStore(state => state.results[sourceId])
  const status = result?.status ?? 'idle'
  const latency = result?.latency ?? null

  // online 时圆点颜色跟随延迟分档
  const dotColor =
    status === 'online' && latency !== null ? latencyDotColor(latency) : STATUS_DOT_COLORS[status]

  const tooltipText =
    status === 'online' && latency !== null
      ? `可用 · ${latency} ms`
      : result?.errorMessage || STATUS_LABELS[status]

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className={cn(
            'inline-flex shrink-0 items-center gap-1.5 text-xs whitespace-nowrap tabular-nums',
            STATUS_TEXT_COLORS[status],
          )}
        >
          {status === 'testing' ? (
            <Loader2
              aria-hidden="true"
              className="size-2.5 shrink-0 animate-spin motion-reduce:animate-none"
            />
          ) : (
            <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full', dotColor)} />
          )}
          {status === 'online' && latency !== null ? `${latency} ms` : STATUS_LABELS[status]}
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">{tooltipText}</TooltipContent>
    </Tooltip>
  )
}
