import NetworkSettings from '../components/NetworkSettings'
import { Link } from 'react-router'
import { canManageLive, useLiveSettings } from '@/features/live/liveSettings'
import SearchSettings from '../components/SearchSettings'
import ThemeSettings from '../components/ThemeSettings'
import { useSettingStore } from '@/shared/store/settingStore'
import { SettingsSwitch as Switch } from '../components/common'
import { SettingsInput as Input } from '../components/common'
import { SettingsSelectTrigger as SelectTrigger } from '../components/common'
import { Select, SelectContent, SelectItem, SelectValue } from '@/shared/components/ui/select'
import { ChevronDown, Image, KeyRound, Link2 } from 'lucide-react'
import { SettingsItem, SettingsPageShell, SettingsSection } from '../components/common'
import { getPublicEnv } from '@/shared/config/runtimeEnv'

export default function SystemSettings() {
  const live = useLiveSettings()
  const { system, setSystemSettings } = useSettingStore()

  const hasEnvToken = Boolean(getPublicEnv('OKI_TMDB_API_TOKEN'))
  const hasUserToken = Boolean(system.tmdbApiToken)
  const hasTmdbToken = hasEnvToken || hasUserToken
  const tmdbApiBaseUrlPlaceholder =
    getPublicEnv('OKI_TMDB_API_BASE_URL') || 'https://api.themoviedb.org/3'
  const tmdbImageBaseUrlPlaceholder =
    getPublicEnv('OKI_TMDB_IMAGE_BASE_URL') || 'https://image.tmdb.org/t/p/'

  return (
    <SettingsPageShell
      title="系统设置"
      description="设置界面主题、搜索历史、网络请求及 TMDB 内容增强。"
    >
      <div className="settings-split grid min-w-0 items-start gap-7">
        <div className="min-w-0 space-y-7">
          <ThemeSettings />
          <SearchSettings />
          {canManageLive() && (
            <SettingsSection
              title="直播"
              action={live.enabled && <Link to="/live" className="text-sm underline">管理频道</Link>}
            >
              <SettingsItem
                title="启用直播"
                description="使用自己的 M3U 频道和 XMLTV 节目单。收藏与最近观看仅保存在本机，关闭后保留数据。"
                control={<Switch checked={live.enabled} onCheckedChange={live.setEnabled} />}
              />
            </SettingsSection>
          )}
          <SettingsSection title="系统行为">
            <SettingsItem
              title="自动显示更新日志"
              control={
                <Switch
                  checked={system.isUpdateLogEnabled}
                  onCheckedChange={checked => setSystemSettings({ isUpdateLogEnabled: checked })}
                />
              }
            />
            <SettingsItem
              title="滚动收起导航动画"
              description="下滑收起、上滑恢复；动画性能消耗较高，高性能设备适用。"
              control={
                <Switch
                  checked={system.isScrollChromeAnimationEnabled}
                  onCheckedChange={checked =>
                    setSystemSettings({ isScrollChromeAnimationEnabled: checked })
                  }
                />
              }
            />
          </SettingsSection>
        </div>
        <div className="min-w-0 space-y-7">
          <NetworkSettings />
          <SettingsSection title="TMDB 智能服务" description="为片库补充海报、元数据与推荐。">
            {!hasEnvToken && (
              <SettingsItem
                title="TMDB API Token"
                description="未检测到环境变量时可手动输入，从 themoviedb.org 获取。"
                control={
                  <div className="relative w-48">
                    <KeyRound className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
                    <Input
                      type="password"
                      className="pl-9"
                      value={system.tmdbApiToken}
                      placeholder="输入 TMDB API Token"
                      onChange={e => setSystemSettings({ tmdbApiToken: e.target.value.trim() })}
                    />
                  </div>
                }
              />
            )}
            <SettingsItem
              title="TMDB 智能模式"
              description={
                hasTmdbToken
                  ? '补充元数据、海报与推荐，关闭后仅用视频源数据。'
                  : '请先输入 TMDB API Token。'
              }
              control={
                <Switch
                  checked={system.tmdbEnabled}
                  disabled={!hasTmdbToken}
                  onCheckedChange={checked => setSystemSettings({ tmdbEnabled: checked })}
                />
              }
            />
            {system.tmdbEnabled && (
              <>
                <SettingsItem
                  title="TMDB 内容语言"
                  control={
                    <div className="max-w-full">
                      <Select
                        value={system.tmdbLanguage}
                        onValueChange={value => setSystemSettings({ tmdbLanguage: value })}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="zh-CN">简体中文</SelectItem>
                          <SelectItem value="zh-TW">繁體中文</SelectItem>
                          <SelectItem value="en-US">English</SelectItem>
                          <SelectItem value="ja-JP">日本語</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  }
                />
                <SettingsItem
                  title="TMDB 图片质量"
                  description="高质量消耗更多流量。"
                  control={
                    <div className="max-w-full">
                      <Select
                        value={system.tmdbImageQuality}
                        onValueChange={(value: 'low' | 'medium' | 'high') =>
                          setSystemSettings({ tmdbImageQuality: value })
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="low">低（w342）</SelectItem>
                          <SelectItem value="medium">中（w500/w780）</SelectItem>
                          <SelectItem value="high">高（original）</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  }
                />
              </>
            )}
            <details className="group">
              <summary className="text-muted-foreground focus-visible:ring-ring flex min-h-14 cursor-pointer list-none items-center justify-between rounded-md text-sm outline-none focus-visible:ring-2 [&::-webkit-details-marker]:hidden">
                接口与图片地址
                <ChevronDown aria-hidden="true" className="size-4 group-open:rotate-180" />
              </summary>
              <div className="divide-border divide-y">
                <SettingsItem
                  title="TMDB API Base URL"
                  description="支持绝对或相对路径，留空回退默认地址。"
                  control={
                    <div className="relative w-48">
                      <Link2 className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
                      <Input
                        type="text"
                        className="pl-9"
                        value={system.tmdbApiBaseUrl}
                        placeholder={tmdbApiBaseUrlPlaceholder}
                        onChange={e => setSystemSettings({ tmdbApiBaseUrl: e.target.value })}
                      />
                    </div>
                  }
                />
                <SettingsItem
                  title="TMDB 图片 Base URL"
                  description="支持绝对或相对路径，留空回退默认地址。"
                  control={
                    <div className="relative w-48">
                      <Image className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
                      <Input
                        type="text"
                        className="pl-9"
                        value={system.tmdbImageBaseUrl}
                        placeholder={tmdbImageBaseUrlPlaceholder}
                        onChange={e => setSystemSettings({ tmdbImageBaseUrl: e.target.value })}
                      />
                    </div>
                  }
                />
              </div>
            </details>
          </SettingsSection>
        </div>
      </div>
    </SettingsPageShell>
  )
}
