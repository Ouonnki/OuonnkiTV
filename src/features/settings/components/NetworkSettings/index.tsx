import { SettingsInput as Input } from '../common'
import { SettingsSwitch as Switch } from '../common'
import { Link } from 'lucide-react'
import { useSettingStore } from '@/shared/store/settingStore'
import { SettingsItem, SettingsSection } from '../common'

export default function NetworkSettings() {
  const { network, setNetworkSettings } = useSettingStore()

  return (
    <SettingsSection title="网络设置" description="为搜索请求设置代理与默认限制。">
      <SettingsItem
        title="启用请求代理"
        description="关闭后直接请求源站。"
        control={
          <Switch
            checked={network.isProxyEnabled}
            onCheckedChange={checked => setNetworkSettings({ isProxyEnabled: checked })}
          />
        }
      />
      <SettingsItem
        title="代理地址"
        description="支持 /proxy?url=、完整地址，或使用 {url} 占位符。"
        control={
          <div className="relative w-48">
            <Link className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
            <Input
              type="text"
              className="pl-9"
              value={network.proxyUrl}
              placeholder="/proxy?url="
              onChange={e => setNetworkSettings({ proxyUrl: e.target.value })}
            />
          </div>
        }
      />
      <SettingsItem
        title="默认超时时间（ms）"
        description="未单独配置超时的源使用此值。"
        control={
          <div className="w-24">
            <Input
              type="number"
              min={300}
              step={100}
              className="tabular-nums"
              value={network.defaultTimeout}
              onChange={e =>
                setNetworkSettings({ defaultTimeout: Number.parseInt(e.target.value, 10) || 0 })
              }
            />
          </div>
        }
      />
      <SettingsItem
        title="默认重试次数"
        control={
          <div className="w-24">
            <Input
              type="number"
              min={0}
              max={10}
              className="tabular-nums"
              value={network.defaultRetry}
              onChange={e =>
                setNetworkSettings({ defaultRetry: Number.parseInt(e.target.value, 10) || 0 })
              }
            />
          </div>
        }
      />
      <SettingsItem
        title="并发请求限制"
        description="同时发出的最大搜索请求数。"
        control={
          <div className="w-24">
            <Input
              type="number"
              min={1}
              max={10}
              className="tabular-nums"
              value={network.concurrencyLimit}
              onChange={e =>
                setNetworkSettings({ concurrencyLimit: Number.parseInt(e.target.value, 10) || 3 })
              }
            />
          </div>
        }
      />
    </SettingsSection>
  )
}
