import { cn } from '@/shared/lib'
import { Loader2 } from 'lucide-react'
import { useHealthStore, type HealthStatus } from '@/shared/store/healthStore'

interface SubscriptionHealthBadgeProps {
  subscriptionId: string
}

// /NN 与 color-mix 任意值类在本构建链均失效，半透明边/底改由 settings.css 预混变量提供
const DESTRUCTIVE_BADGE =
  'border-[var(--settings-destructive-border)] bg-[var(--settings-destructive-soft)] text-destructive'

// 超时是暂态网络问题，用暖色 warning 与「不可达/异常」区分
const WARNING_BADGE =
  'border-[var(--settings-warning-border)] bg-[var(--settings-warning-soft)] text-[var(--settings-warning)]'

const STATUS_COLORS: Record<HealthStatus, string> = {
  idle: '',
  testing: '',
  online:
    'border-[var(--settings-success-border)] bg-[var(--settings-success-soft)] text-[var(--settings-success)]',
  offline: DESTRUCTIVE_BADGE,
  timeout: WARNING_BADGE,
  error: DESTRUCTIVE_BADGE,
}

const STATUS_LABELS: Record<HealthStatus, string> = {
  idle: '',
  testing: '检测中',
  online: '可达',
  offline: '不可达',
  timeout: '超时',
  error: '异常',
}

export default function SubscriptionHealthBadge({ subscriptionId }: SubscriptionHealthBadgeProps) {
  const healthKey = `subscription:${subscriptionId}`
  const result = useHealthStore(state => state.results[healthKey])

  if (!result || result.status === 'idle') return null

  if (result.status === 'testing') {
    return (
      <Loader2 className="text-muted-foreground size-3 shrink-0 animate-spin motion-reduce:animate-none" />
    )
  }

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs',
        STATUS_COLORS[result.status],
      )}
    >
      {STATUS_LABELS[result.status]}
      {result.latency !== null && <span className="tabular-nums">{result.latency}ms</span>}
    </span>
  )
}
