import { SettingsSwitch as Switch } from '../common'
import { SettingsInput as Input } from '../common'
import { useSettingStore } from '@/shared/store/settingStore'
import { SettingsItem, SettingsSection } from '../common'

export default function SearchSettings() {
  const { search, setSearchSettings } = useSettingStore()

  return (
    <SettingsSection title="搜索历史">
      <SettingsItem
        title="开启搜索历史"
        control={
          <Switch
            checked={search.isSearchHistoryEnabled}
            onCheckedChange={checked => setSearchSettings({ isSearchHistoryEnabled: checked })}
          />
        }
      />
      <SettingsItem
        title="显示搜索历史"
        control={
          <Switch
            checked={search.isSearchHistoryVisible}
            onCheckedChange={checked => setSearchSettings({ isSearchHistoryVisible: checked })}
          />
        }
      />
      <SettingsItem
        title="搜索历史上限"
        description="超出后清除最早记录。"
        control={
          <div className="w-24">
            <Input
              type="number"
              min={5}
              max={100}
              step={5}
              value={search.maxSearchHistoryCount}
              onChange={e =>
                setSearchSettings({
                  maxSearchHistoryCount: Number.parseInt(e.target.value, 10) || 20,
                })
              }
            />
          </div>
        }
      />
    </SettingsSection>
  )
}
