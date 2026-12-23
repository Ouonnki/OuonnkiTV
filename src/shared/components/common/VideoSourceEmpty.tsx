import { ListVideo } from 'lucide-react'
import { Link } from 'react-router'
import { isMember } from '@/shared/lib/household'
import { useApiStore } from '@/shared/store/apiStore'
import { Button } from '@/shared/components/ui/button'
import { ContentState } from './ContentState'

export function VideoSourceEmpty({ compact = false }: { compact?: boolean }) {
  const configured = useApiStore(state => state.videoAPIs.length > 0)
  const unassigned = !configured && isMember()
  const description = unassigned
    ? '尚未分配视频源，请联系管理员。'
    : configured
      ? '在设置中启用至少一个视频源后再试。'
      : compact
        ? '暂无启用的视频源，请先在设置中添加或启用视频源'
        : '添加视频源后，就可以浏览片库和搜索影片。'

  return (
    <ContentState
      icon={ListVideo}
      heading={compact ? 'h2' : 'h1'}
      title={configured ? '视频源已停用' : compact ? '需要视频源' : '暂无视频源'}
      description={description}
      compact={compact}
    >
      <Button asChild variant="outline">
        <Link to="/settings/source">{unassigned ? '查看授权' : '管理视频源'}</Link>
      </Button>
    </ContentState>
  )
}
