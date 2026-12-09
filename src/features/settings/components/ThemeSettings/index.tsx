import { useTheme } from '@/shared/components/theme'
import { Monitor, Moon, Sun } from 'lucide-react'
import { SettingsSection } from '../common'

const modeOptions = [
  { value: 'system', label: '跟随系统', icon: Monitor },
  { value: 'light', label: '浅色', icon: Sun },
  { value: 'dark', label: '深色', icon: Moon },
] as const

export default function ThemeSettings() {
  const { mode, changeMode } = useTheme()

  return (
    <SettingsSection title="界面外观" description="切换主题，查看设置页的显示效果。">
      <fieldset>
        <legend className="sr-only">主题模式</legend>
        <div className="bg-card border-border grid grid-cols-3 gap-1 rounded-lg border p-1.5">
          {modeOptions.map(({ value, label, icon: Icon }) => (
            <label key={value} className="min-w-0 cursor-pointer">
              <input
                className="peer sr-only"
                type="radio"
                name="settings-theme"
                value={value}
                checked={mode === value}
                onChange={() => changeMode(value)}
              />
              <span className="text-muted-foreground peer-checked:border-border peer-checked:text-foreground peer-focus-visible:ring-ring flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-transparent px-1 text-xs font-medium whitespace-nowrap peer-checked:bg-[var(--settings-field)] peer-checked:font-semibold peer-focus-visible:ring-2 hover:bg-[var(--settings-field)] sm:text-sm">
                <Icon aria-hidden="true" className="size-4 shrink-0" />
                {label}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
    </SettingsSection>
  )
}
