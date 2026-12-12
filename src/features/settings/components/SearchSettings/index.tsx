import { Select, SelectContent, SelectItem, SelectValue } from '@/shared/components/ui/select'
import { useApiStore } from '@/shared/store/apiStore'
import { useSettingStore } from '@/shared/store/settingStore'
import {
  SettingsInput as Input,
  SettingsItem,
  SettingsSection,
  SettingsSelectTrigger as SelectTrigger,
  SettingsSwitch as Switch,
} from '../common'

export default function SearchSettings() {
  const { search, setSearchSettings, system } = useSettingStore()
  const enabledSources = useApiStore(state => state.videoAPIs).filter(source => source.isEnabled)
  const selected = enabledSources.find(source => source.id === search.suggestionSourceId)
  const unavailable = Boolean(search.suggestionSourceId && !selected)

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
      {!system.tmdbEnabled && (
        <SettingsItem
          title="直连搜索联想"
          description={
            unavailable
              ? '已选源不可用，暂时只匹配可见的搜索历史。'
              : '默认只匹配可见的搜索历史。选择视频源后，会在输入时将关键词发给该源。'
          }
          control={
            <Select
              value={selected ? `source:${selected.id}` : unavailable ? 'unavailable' : 'local'}
              onValueChange={value =>
                setSearchSettings({
                  suggestionSourceId: value === 'local' ? undefined : value.slice('source:'.length),
                })
              }
            >
              <SelectTrigger className="w-40 max-w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="max-w-[min(20rem,85vw)]">
                <SelectItem value="local">仅本地历史</SelectItem>
                {unavailable && (
                  <SelectItem value="unavailable" disabled>
                    原视频源不可用
                  </SelectItem>
                )}
                {enabledSources.map(source => (
                  <SelectItem key={source.id} value={`source:${source.id}`}>
                    {source.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          }
        />
      )}
    </SettingsSection>
  )
}
