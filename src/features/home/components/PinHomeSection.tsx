import { Pin, PinOff } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { sectionKey, type HomeSection } from '@/shared/lib/homeSections'
import { useHomeSections } from '../hooks/useHomeSections'

export function PinHomeSection({ section }: { section: HomeSection }) {
  const { sections, save } = useHomeSections()
  const key = sectionKey(section)
  const pinned = sections.some(entry => sectionKey(entry) === key && !entry.hidden)
  const Icon = pinned ? PinOff : Pin

  function toggle() {
    const remaining = sections.filter(entry => sectionKey(entry) !== key)
    save(pinned ? remaining : [...remaining, section])
  }

  return (
    <Button type="button" size="sm" variant="outline" onClick={toggle} aria-pressed={pinned}>
      <Icon aria-hidden />
      {pinned ? '取消固定' : '固定到首页'}
    </Button>
  )
}
