import { useState } from 'react'
import { useSettingStore } from '@/shared/store/settingStore'
import { useApiStore } from '@/shared/store/apiStore'
import { useTmdbEnabled } from '@/shared/hooks/useTmdbMode'
import { clearBusinessCaches } from '@/shared/lib/cache/businessCache'
import { ConfirmModal } from '@/shared/components/common/ConfirmModal'
import { SettingsSwitch as Switch } from '../common'
import { SettingsInput as Input } from '../common'
import { SettingsSelectTrigger as SelectTrigger } from '../common'
import { Select, SelectContent, SelectItem, SelectValue } from '@/shared/components/ui/select'
import { toast } from 'sonner'
import { Database, ChevronDown, Trash2 } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { SettingsItem, SettingsPageShell, SettingsSection } from '../common'
import PlaybackPreview from './PlaybackPreview'

export default function PlaybackSettings() {
  const { playback, setPlaybackSettings } = useSettingStore()
  const { adFilteringEnabled, setAdFilteringEnabled } = useApiStore()
  const tmdbEnabled = useTmdbEnabled()
  const [confirmClearCacheOpen, setConfirmClearCacheOpen] = useState(false)

  return (
    <SettingsPageShell
      title="播放设置"
      description="调整续播、观看记录和播放器外观，实时预览控件变化。"
    >
      <div className="settings-split grid min-w-0 items-start gap-7">
        <PlaybackPreview color={playback.playerThemeColor} volume={playback.defaultVolume} />
        <div className="min-w-0 space-y-7">
          <SettingsSection title="播放行为">
            <SettingsItem
              title="开启观看记录"
              control={
                <Switch
                  checked={playback.isViewingHistoryEnabled}
                  onCheckedChange={checked =>
                    setPlaybackSettings({ isViewingHistoryEnabled: checked })
                  }
                />
              }
            />
            <SettingsItem
              title="详情页显示观看进度"
              control={
                <Switch
                  checked={playback.isViewingHistoryVisible}
                  onCheckedChange={checked =>
                    setPlaybackSettings({ isViewingHistoryVisible: checked })
                  }
                />
              }
            />
            <SettingsItem
              title="自动续播下一集"
              control={
                <Switch
                  checked={playback.isAutoPlayEnabled}
                  onCheckedChange={checked => setPlaybackSettings({ isAutoPlayEnabled: checked })}
                />
              }
            />
            <SettingsItem
              title="断流时自动换源"
              description="当前线路重试失败后，最多自动尝试一个确认同集的备用源。可在播放器撤回。"
              control={
                <Switch
                  checked={playback.isAutoSourceSwitchEnabled === true}
                  onCheckedChange={checked => setPlaybackSettings({ isAutoSourceSwitchEnabled: checked })}
                />
              }
            />
            <SettingsItem
              title="跳过切片广告"
              description="检测 #EXT-X-DISCONTINUITY 标记并跳过。"
              control={
                <Switch
                  checked={adFilteringEnabled}
                  onCheckedChange={checked => setAdFilteringEnabled(checked)}
                />
              }
            />
            <SettingsItem
              title="剧集默认显示顺序"
              control={
                <Select
                  value={playback.defaultEpisodeOrder}
                  onValueChange={(value: 'asc' | 'desc') =>
                    setPlaybackSettings({ defaultEpisodeOrder: value })
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="选择顺序" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="asc">正序（1, 2, 3...）</SelectItem>
                    <SelectItem value="desc">倒序（..., 3, 2, 1）</SelectItem>
                  </SelectContent>
                </Select>
              }
            />
          </SettingsSection>

          <SettingsSection title="播放器外观">
            <SettingsItem
              title="默认音量"
              description="下次打开播放页生效。"
              control={
                <div className="flex items-center gap-2">
                  <Input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    className="settings-range w-24 border-0 bg-transparent p-0 shadow-none"
                    value={Math.round(playback.defaultVolume * 100)}
                    onChange={event =>
                      setPlaybackSettings({ defaultVolume: Number(event.target.value) / 100 })
                    }
                  />
                  <span className="text-muted-foreground w-9 text-right text-xs tabular-nums">
                    {Math.round(playback.defaultVolume * 100)}%
                  </span>
                </div>
              }
            />
            <SettingsItem
              title="播放器主题色"
              description="进度条与高亮的颜色。"
              control={
                <div className="flex items-center gap-2">
                  <Input
                    aria-label="播放器主题色"
                    type="color"
                    className="border-border size-9 cursor-pointer rounded-md border bg-transparent p-0.5"
                    value={playback.playerThemeColor}
                    onChange={e => setPlaybackSettings({ playerThemeColor: e.target.value })}
                  />
                  <span className="text-muted-foreground text-xs">{playback.playerThemeColor}</span>
                </div>
              }
            />
            <SettingsItem
              title="观看历史上限"
              description="超出后清除最早记录。"
              control={
                <div className="w-24">
                  <Input
                    type="number"
                    min={10}
                    max={500}
                    step={10}
                    value={playback.maxViewingHistoryCount}
                    onChange={e =>
                      setPlaybackSettings({
                        maxViewingHistoryCount: Number.parseInt(e.target.value, 10) || 50,
                      })
                    }
                  />
                </div>
              }
            />
          </SettingsSection>
        </div>
      </div>

      <details className="group border-border border-t">
        <summary className="focus-visible:ring-ring flex min-h-14 cursor-pointer list-none items-center justify-between rounded-md text-sm font-semibold outline-none focus-visible:ring-2 [&::-webkit-details-marker]:hidden">
          高级播放选项
          <ChevronDown
            aria-hidden="true"
            className="text-muted-foreground size-4 group-open:rotate-180"
          />
        </summary>
        <p className="text-muted-foreground mb-3 text-xs">修改后下次打开播放页生效。</p>
        <div className="settings-section-body divide-border divide-y">
          <SettingsItem
            title="循环播放"
            control={
              <Switch
                checked={playback.isLoopEnabled}
                onCheckedChange={checked => setPlaybackSettings({ isLoopEnabled: checked })}
              />
            }
          />
          <SettingsItem
            title="画中画"
            control={
              <Switch
                checked={playback.isPipEnabled}
                onCheckedChange={checked => setPlaybackSettings({ isPipEnabled: checked })}
              />
            }
          />
          <SettingsItem
            title="自动迷你播放器"
            control={
              <Switch
                checked={playback.isAutoMiniEnabled}
                onCheckedChange={checked => setPlaybackSettings({ isAutoMiniEnabled: checked })}
              />
            }
          />
          <SettingsItem
            title="移动端手势操作"
            description="仅在移动端网页全屏下生效。"
            control={
              <Switch
                checked={playback.isMobileGestureEnabled}
                onCheckedChange={checked =>
                  setPlaybackSettings({ isMobileGestureEnabled: checked })
                }
              />
            }
          />
          <SettingsItem
            title="长按倍速倍率"
            description="范围 1~5，步进 0.5。"
            control={
              <div className="w-24">
                <Input
                  type="number"
                  min={1}
                  max={5}
                  step={0.5}
                  value={playback.longPressPlaybackRate}
                  onChange={e => {
                    const val = Number.parseFloat(e.target.value)
                    if (Number.isNaN(val)) return
                    setPlaybackSettings({
                      longPressPlaybackRate: Math.max(1, Math.min(5, val)),
                    })
                  }}
                />
              </div>
            }
          />
          <SettingsItem
            title="全屏隐藏收起态进度条"
            description="网页或系统全屏时生效。"
            control={
              <Switch
                checked={playback.isFullscreenProgressHidden}
                onCheckedChange={checked =>
                  setPlaybackSettings({ isFullscreenProgressHidden: checked })
                }
              />
            }
          />
          <SettingsItem
            title="截图"
            control={
              <Switch
                checked={playback.isScreenshotEnabled}
                onCheckedChange={checked => setPlaybackSettings({ isScreenshotEnabled: checked })}
              />
            }
          />
        </div>
      </details>

      {tmdbEnabled && (
        <SettingsSection title="TMDB 匹配缓存" icon={<Database className="size-4" />}>
          <SettingsItem
            title="缓存过期时长（小时）"
            description="超过后自动失效并重新请求，范围 1~168 小时。"
            control={
              <div className="w-24">
                <Input
                  type="number"
                  min={1}
                  max={168}
                  step={1}
                  value={playback.tmdbMatchCacheTTLHours}
                  onChange={e => {
                    const inputVal = Number.parseInt(e.target.value, 10)
                    if (Number.isNaN(inputVal)) return
                    setPlaybackSettings({
                      tmdbMatchCacheTTLHours: Math.max(1, Math.min(168, inputVal)),
                    })
                  }}
                />
              </div>
            }
          />
          <SettingsItem
            title="清空匹配缓存"
            control={
              <Button
                variant="outline"
                size="sm"
                className="h-8 px-3"
                onClick={() => setConfirmClearCacheOpen(true)}
              >
                <Trash2 className="size-4" />
                清空缓存
              </Button>
            }
          />
        </SettingsSection>
      )}

      {tmdbEnabled && (
        <ConfirmModal
          isOpen={confirmClearCacheOpen}
          onClose={() => setConfirmClearCacheOpen(false)}
          onConfirm={() => {
            clearBusinessCaches()
            toast.success('已清空 TMDB 匹配缓存')
          }}
          title="确认清空 TMDB 匹配缓存？"
          description="删除全部匹配缓存，下次使用时重新请求。"
          confirmText="确认清空"
          isDestructive
        />
      )}
    </SettingsPageShell>
  )
}
