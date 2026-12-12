import { useEffect, useRef, useState } from 'react'
import type Artplayer from 'artplayer'
import { SkipForward } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/shared/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/shared/components/ui/dialog'
import { Switch } from '@/shared/components/ui/switch'
import {
  fitsDuration,
  listenForSkips,
  loadSkipRule,
  markSkipPoint,
  saveSkipRule,
  type EpisodeSkipRule,
} from '../lib/episodeSkip'

interface EpisodeSkipProps {
  art: Artplayer | null
  ruleKey: string
  episodeIndex: number
  autoNext: boolean
}

function clock(time: number) {
  const whole = Math.floor(time)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

export function EpisodeSkip(props: EpisodeSkipProps) {
  // 切集时恢复本次停用开关，换季或切源时载入对应的本地规则。
  return <EpisodeSkipControls key={`${props.ruleKey}:${props.episodeIndex}`} {...props} />
}

function EpisodeSkipControls({ art, ruleKey, autoNext }: EpisodeSkipProps) {
  const [rule, setRule] = useState(() => loadSkipRule(ruleKey))
  const [disabled, setDisabled] = useState(false)
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState({ time: 0, duration: 0 })
  const resume = useRef<HTMLVideoElement | null>(null)
  const video = art?.video

  useEffect(() => {
    if (!art || !rule || disabled) return
    return listenForSkips(art.video, rule, autoNext, message => {
      art.notice.show = message
    })
  }, [art, rule, autoNext, disabled])

  useEffect(() => {
    if (!video || !open) return
    const update = () => setPosition({ time: video.currentTime, duration: video.duration })
    update()
    video.addEventListener('timeupdate', update)
    video.addEventListener('durationchange', update)
    return () => {
      video.removeEventListener('timeupdate', update)
      video.removeEventListener('durationchange', update)
    }
  }, [open, video])

  const changeOpen = (next: boolean) => {
    if (video && next) {
      resume.current = video.paused || video.ended ? null : video
      video.pause()
    } else if (video && resume.current === video) {
      resume.current = null
      void video.play().catch(() => toast.info('请手动继续播放'))
    }
    setOpen(next)
  }

  const updateRule = (next: EpisodeSkipRule | null) => {
    if (!saveSkipRule(ruleKey, next)) {
      toast.error('无法保存规则，请检查浏览器存储空间')
      return
    }
    setRule(next)
    if (!next) setDisabled(false)
  }

  const { time, duration } = position
  const ready = Number.isFinite(duration) && duration > 0
  const incompatible = ready && rule && !fitsDuration(rule, duration)

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" disabled={!video || !ruleKey}>
          <SkipForward aria-hidden="true" />
          片头片尾
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>跳过片头片尾</DialogTitle>
          <DialogDescription>
            在片头结束或片尾开始的位置打开此面板。标记会自动保存到本机，后续剧集沿用。
          </DialogDescription>
        </DialogHeader>
        <div className="bg-muted flex items-center justify-between rounded-md px-3 py-2 text-sm">
          <span>当前进度</span>
          <span className="font-medium tabular-nums">
            {ready ? `${clock(time)} / ${clock(duration)}` : '等待读取时长'}
          </span>
        </div>
        {incompatible && (
          <p role="status" className="text-muted-foreground text-sm">
            本集时长与原规则（{clock(rule.duration)}）不符，已暂停跳过。清除规则后可重新标记。
          </p>
        )}
        <div className="divide-border divide-y">
          {(['intro', 'outro'] as const).map(point => {
            const value = rule?.[point]
            const next = markSkipPoint(rule, point, time, duration)
            return (
              <div key={point} className="flex items-center justify-between gap-3 py-3">
                <div>
                  <p className="text-sm font-medium">
                    {point === 'intro' ? '片头结束' : '片尾剩余'}
                  </p>
                  <p className="text-muted-foreground text-xs tabular-nums">
                    {value ? clock(value) : '未标记'}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!next}
                  onClick={() => next && updateRule(next)}
                >
                  {point === 'intro' ? '标记片头' : '标记片尾'}
                </Button>
              </div>
            )
          })}
          <label className="flex items-center justify-between gap-3 py-3 text-sm">
            本集暂不跳过
            <Switch checked={disabled} disabled={!rule} onCheckedChange={setDisabled} />
          </label>
        </div>
        <div className="flex justify-between gap-3">
          <Button variant="ghost" disabled={!rule} onClick={() => updateRule(null)}>
            清除规则
          </Button>
          <Button onClick={() => changeOpen(false)}>完成</Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
