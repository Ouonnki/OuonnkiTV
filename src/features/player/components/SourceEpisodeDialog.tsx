import type { DetailResult } from '@ouonnki/cms-core'
import { Button } from '@/shared/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/shared/components/ui/dialog'
import { episodeNames } from '../lib/episodeSwitch'

interface SourceEpisodeDialogProps {
  detail: DetailResult
  reason: string
  onSelect: (index: number) => void
  onCancel: () => void
}

export function SourceEpisodeDialog({ detail, reason, onSelect, onCancel }: SourceEpisodeDialogProps) {
  return (
    <Dialog open onOpenChange={open => { if (!open) onCancel() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>请重新选择剧集</DialogTitle>
          <DialogDescription className="break-words">
            {reason}。请从「{detail.videoInfo?.source_name}」的《{detail.videoInfo?.title}》中选择，
            所选集将从头播放。
          </DialogDescription>
        </DialogHeader>
        <div className="grid max-h-[48dvh] grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
          {episodeNames(detail).map((name, index) => (
            <Button key={index} variant="secondary" title={name} onClick={() => onSelect(index)}>
              <span className="truncate">{name}</span>
            </Button>
          ))}
        </div>
        <Button variant="outline" onClick={onCancel}>取消</Button>
      </DialogContent>
    </Dialog>
  )
}
