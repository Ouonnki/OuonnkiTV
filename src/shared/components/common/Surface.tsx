import type { ComponentProps } from 'react'
import { cn } from '@/shared/lib'

/**
 * 应用浮动卡片：设计语言「Surface」配方的唯一真值源（openspec/specs/design-language/spec.md）。
 * 布局级卡片（导航栏、内容区、横幅）一律用它，不要手写 rounded-lg + border + bg-sidebar 组合。
 */
export function Surface({
  as: Component = 'div',
  className,
  ...props
}: ComponentProps<'div'> & { as?: 'div' | 'nav' }) {
  return (
    <Component
      data-slot="surface"
      className={cn('border-border bg-sidebar rounded-lg border shadow-sm', className)}
      {...props}
    />
  )
}
