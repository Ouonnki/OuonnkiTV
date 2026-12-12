import { useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import type { VideoCategory } from '@ouonnki/cms-core'
import { Button } from '@/shared/components/ui/button'
import { useIsMobile } from '@/shared/hooks/use-mobile'

interface CategoryFilterProps {
  categories: VideoCategory[]
  categoryId?: string
  onChange: (id?: string) => void
}

export function CategoryFilter({ categories, categoryId, onChange }: CategoryFilterProps) {
  const [expanded, setExpanded] = useState(false)
  const limit = useIsMobile() ? 4 : 9
  if (!categories.length && !categoryId) return null

  // 从深链接进入或收起分类时，当前筛选始终可见，并且可以切回全部。
  const visible = expanded ? [...categories] : categories.slice(0, limit)
  if (categoryId && !visible.some(item => item.id === categoryId)) {
    const active = categories.find(item => item.id === categoryId)
    if (!expanded && categories.length > limit) visible.pop()
    visible.push(active ?? { id: categoryId, name: `分类 ${categoryId}` })
  }

  return (
    <div role="group" aria-label="影片分类" className="flex flex-wrap items-center gap-1.5">
      {[{ id: '', name: '全部' }, ...visible].map(({ id, name }) => {
        const selected = id === (categoryId ?? '')
        return (
          <Button
            key={id}
            variant={selected ? 'default' : 'ghost'}
            size="sm"
            className="max-w-full rounded-full px-3 motion-reduce:transition-none"
            aria-pressed={selected}
            onClick={() => {
              if (!selected) onChange(id || undefined)
              setExpanded(false)
            }}
          >
            <span className="truncate">{name}</span>
          </Button>
        )
      })}
      {categories.length > limit && (
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground rounded-full"
          aria-expanded={expanded}
          onClick={() => setExpanded(value => !value)}
        >
          {expanded ? '收起' : '更多'}
          {expanded ? <ChevronUp /> : <ChevronDown />}
        </Button>
      )}
    </div>
  )
}
