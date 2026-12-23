import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'

interface ContentStateProps {
  icon: LucideIcon
  title: string
  description?: string
  children?: ReactNode
  compact?: boolean
  error?: boolean
  heading?: 'h1' | 'h2'
}

/** 内容列中的空态或错误提示，沿用外层 Surface，不再嵌套卡片。 */
export function ContentState({
  icon: Icon,
  title,
  description,
  children,
  compact,
  error,
  heading: Heading = 'h2',
}: ContentStateProps) {
  return (
    <div className={`flex flex-col items-center gap-4 px-4 text-center ${compact ? 'py-8' : 'py-16 sm:py-20'}`}>
      <Icon aria-hidden className="text-muted-foreground size-10" strokeWidth={1.5} />
      <div role={error ? 'alert' : 'status'} className="max-w-sm space-y-1.5 wrap-anywhere">
        <Heading className="text-foreground text-base font-semibold text-balance">{title}</Heading>
        {description && <p className="text-muted-foreground text-sm leading-6 text-pretty">{description}</p>}
      </div>
      {children && <div className="flex flex-wrap justify-center gap-2 max-sm:[&_[data-slot=button]]:min-h-11">{children}</div>}
    </div>
  )
}
