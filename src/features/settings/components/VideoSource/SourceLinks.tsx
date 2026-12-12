import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { useFavoritesStore } from '@/features/favorites/store/favoritesStore'
import { Button } from '@/shared/components/ui/button'
import { ConfirmModal } from '@/shared/components/common/ConfirmModal'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/components/ui/select'
import {
  latestSourceLinkBackup,
  linkSources,
  previewSourceLinks,
  restoreSourceLinks,
} from '@/shared/lib/sourceLinks'
import { isLegacySourceCode } from '@/shared/lib/subscriptionSources'
import { useApiStore } from '@/shared/store/apiStore'
import { useViewingHistoryStore } from '@/shared/store/viewingHistoryStore'
import { SettingsItem, SettingsSection } from '../common'

function sourceHost(url: string) {
  try {
    return new URL(url).host
  } catch {
    return '地址无效'
  }
}

export default function SourceLinks() {
  const sources = useApiStore(state => state.videoAPIs)
  const favorites = useFavoritesStore(state => state.favorites)
  const history = useViewingHistoryStore(state => state.viewingHistory)
  const groups = useMemo(
    () => previewSourceLinks(sources, favorites, history),
    [sources, favorites, history],
  )
  const [backup, setBackup] = useState(latestSourceLinkBackup)
  const [open, setOpen] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [choices, setChoices] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  if (!groups.length && !backup) return null

  const targets = sources.filter(s => !isLegacySourceCode(s.id))
  const selected = groups.filter(g => targets.some(s => s.id === (choices[g.key] ?? g.suggestedId)))
  const count = selected.reduce((sum, g) => sum + g.favorites.length + g.history.length, 0)
  const migrate = () => {
    try {
      linkSources(selected, choices)
      setBackup(latestSourceLinkBackup())
      setOpen(false)
      toast.success(`已更新 ${count} 条记录的关联`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '无法更新关联，请检查浏览器剩余空间')
    }
  }
  const restore = () => {
    if (!backup) return
    try {
      restoreSourceLinks(backup)
      setBackup(latestSourceLinkBackup())
      toast.success('已恢复原来的关联')
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : '无法恢复关联')
    }
  }

  return (
    <SettingsSection id="source-links" title="视频源关联">
      {groups.length > 0 && (
        <SettingsItem
          title="重新关联视频源"
          description={`${groups.length} 个旧版或已移除的来源涉及收藏和观看历史。确认前会保留原记录。`}
          control={
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setError('')
                setChoices({})
                setOpen(true)
              }}
            >
              预览迁移
            </Button>
          }
        />
      )}
      {backup && (
        <SettingsItem
          title="上次迁移副本"
          description={`${new Date(backup.createdAt).toLocaleString()} · ${backup.favorites.length} 条收藏，${backup.history.length} 条观看历史`}
          control={
            <Button variant="outline" size="sm" onClick={() => setRestoring(true)}>
              恢复关联
            </Button>
          }
        />
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>预览视频源迁移</DialogTitle>
            <DialogDescription>
              仅选择沿用原影片编号的视频源。未选择的记录保持原样，迁移前会在此浏览器保存可恢复的副本。
            </DialogDescription>
          </DialogHeader>
          {!targets.length && (
            <p className="text-muted-foreground text-sm">请先添加视频源或刷新订阅。</p>
          )}
          {groups.map(group => (
            <div key={group.key} className="min-w-0 space-y-2">
              <p className="text-sm font-semibold break-all">{group.sourceName || '未知来源'}</p>
              <ul className="text-muted-foreground max-h-32 space-y-1 overflow-y-auto text-xs break-all">
                {group.favorites.map(item => (
                  <li key={item.id}>收藏 · {item.media.vodName}</li>
                ))}
                {group.history.map((item, i) => (
                  <li key={i}>
                    历史 · {item.title} {item.episodeName || `第 ${item.episodeIndex + 1} 集`}
                  </li>
                ))}
              </ul>
              <Select
                value={choices[group.key] ?? group.suggestedId ?? ''}
                onValueChange={id => {
                  setChoices(prev => ({ ...prev, [group.key]: id === '__keep__' ? '' : id }))
                  setError('')
                }}
              >
                <SelectTrigger
                  className="w-full min-w-0"
                  aria-label={`${group.sourceName} 的目标视频源`}
                >
                  <SelectValue placeholder="保留原记录" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__keep__">保留原记录</SelectItem>
                  {targets.map(source => (
                    <SelectItem key={source.id} value={source.id}>
                      {source.name} · {sourceHost(source.url)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ))}
          {error && (
            <p className="text-destructive text-sm" role="alert">
              {error}
            </p>
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">取消</Button>
            </DialogClose>
            <Button disabled={!count} onClick={migrate}>
              确认迁移 {count} 条记录
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmModal
        isOpen={restoring}
        onClose={() => setRestoring(false)}
        onConfirm={restore}
        title="恢复上次迁移前的关联？"
        description="将保留当前进度和其他记录。已移除的视频源不会被重新添加。"
        confirmText="确认恢复"
      />
    </SettingsSection>
  )
}
