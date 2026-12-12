import { useMemo } from 'react'
import { homeSectionSchema, sectionKey, type HomeSection } from '@/shared/lib/homeSections'
import { useSettingStore } from '@/shared/store/settingStore'

export function useHomeSections() {
  const stored = useSettingStore(state => state.system.homeSections)
  const setSystem = useSettingStore(state => state.setSystemSettings)
  const sections = useMemo(() => {
    const entries = new Map<string, HomeSection>()
    for (const item of Array.isArray(stored) ? stored : []) {
      const parsed = homeSectionSchema.safeParse(item)
      if (parsed.success) entries.set(sectionKey(parsed.data), parsed.data)
    }
    return [...entries.values()]
  }, [stored])

  const save = (homeSections: HomeSection[]) => setSystem({ homeSections })
  return { sections, save }
}
