import { ArrowUpRight, ChevronRight, Pencil, Rss, Server } from 'lucide-react'
import { Switch } from '@/shared/components/ui/switch'
import { Button } from '@/shared/components/ui/button'
import { useApiStore } from '@/shared/store/apiStore'
import {
  isSubscriptionSource,
  extractSubscriptionId,
  useSubscriptionStore,
} from '@/shared/store/subscriptionStore'
import type { VideoSource } from '@ouonnki/cms-core'
import HealthStatusIndicator from './HealthStatusIndicator'

interface VideoSourceCardProps {
  source: VideoSource
  onEdit: () => void
}

export default function VideoSourceCard({ source, onEdit }: VideoSourceCardProps) {
  const setApiEnabled = useApiStore(state => state.setApiEnabled)
  const isSub = isSubscriptionSource(source.id)
  const subscriptionId = isSub ? extractSubscriptionId(source.id) : null
  const subscriptionName = useSubscriptionStore(
    state => state.subscriptions.find(subscription => subscription.id === subscriptionId)?.name,
  )
  const origin = isSub ? (subscriptionName ? `订阅 · ${subscriptionName}` : '远程订阅') : '手动添加'
  const SourceIcon = isSub ? Rss : Server
  const EditIcon = isSub ? ArrowUpRight : Pencil

  return (
    <div className="settings-source-fields min-h-15 py-2">
      {/* 第一行：接口名称与入口；桌面端也展示接口地址。 */}
      <div className="flex min-w-0 items-center gap-2.5">
        <SourceIcon aria-hidden="true" className="text-muted-foreground size-4 shrink-0" />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold" title={source.name}>
            {source.name}
          </p>
          <p
            className="settings-source-url text-muted-foreground mt-0.5 hidden truncate text-xs"
            title={source.url}
          >
            {source.url}
          </p>
        </div>
      </div>
      {/* 第二行：移动端将来源和响应合并；桌面端分别对齐表头。 */}
      <div className="settings-source-meta text-muted-foreground flex min-w-0 items-center gap-2 pl-6.5 text-xs">
        <span className="min-w-0 truncate" title={origin}>
          {origin}
        </span>
        <HealthStatusIndicator sourceId={source.id} />
      </div>
      <Switch
        className="settings-source-toggle"
        aria-label={`启用 ${source.name}`}
        checked={source.isEnabled}
        onCheckedChange={checked => setApiEnabled(source.id, checked)}
      />
      <Button
        variant="ghost"
        size="icon"
        className="settings-source-edit text-muted-foreground h-11 w-7"
        aria-label={`${isSub ? '查看' : '编辑'} ${source.name}`}
        onClick={onEdit}
      >
        <EditIcon aria-hidden="true" className="settings-source-url hidden size-4" />
        <ChevronRight aria-hidden="true" className="settings-source-chevron size-4" />
      </Button>
    </div>
  )
}
