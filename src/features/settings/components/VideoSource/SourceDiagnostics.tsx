import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { VideoSource } from '@ouonnki/cms-core'
import { Button } from '@/shared/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/shared/components/ui/dialog'
import { Input } from '@/shared/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/components/ui/select'
import { useCmsClient } from '@/shared/hooks'
import { ProbeError, probeFailure, probeMedia, runProbeStep } from '@/shared/lib/mediaProbe'

interface Diagnosis {
  hit?: { title: string; id: string }
  episode?: { label: string; address: string }
  media?: { message: string; elapsedMs: number }
  error?: string
}

function DiagnosticForm({ sources }: { sources: VideoSource[] }) {
  const client = useCmsClient()
  const [sourceId, setSourceId] = useState(sources[0]?.id || '')
  const [query, setQuery] = useState('')
  const [result, setResult] = useState<Diagnosis>()
  const active = useRef<AbortController | null>(null)
  const source = sources.find(entry => entry.id === sourceId)
  const busy = result && !result.error && !result.media
  const failedStep = !result?.hit ? '搜索' : !result.episode ? '详情' : '媒体'

  useEffect(() => {
    setResult(undefined)
    return () => active.current?.abort()
  }, [query, source, client])

  async function diagnose(event: FormEvent) {
    event.preventDefault()
    if (!source || !query.trim() || busy) return
    const selected = { ...source, retry: 0 }
    const controller = new AbortController()
    active.current = controller
    const { signal } = controller
    // 当前源和关键词不变时保留已成功步骤，仅从故障步骤开始重试。
    const next: Diagnosis = result?.error ? { ...result, error: undefined } : {}
    setResult({ ...next })
    try {
      if (!next.hit) {
        const search = await runProbeStep(signal, active =>
          client.search(query.trim(), selected, 1, active),
        )
        if (signal.aborted) return
        if (!search.success)
          throw new ProbeError(search.timedOut ? '请求超时' : '请检查搜索接口和网络设置')
        const item = search.items.find(item => item.vod_id && item.vod_name)
        if (!item) throw new ProbeError('未找到影片，请更换关键词')
        next.hit = { title: item.vod_name, id: String(item.vod_id) }
        setResult({ ...next })
      }
      if (!next.episode) {
        const { id } = next.hit
        const detail = await runProbeStep(signal, active => client.getDetail(id, selected, active))
        if (signal.aborted) return
        if (!detail.success) throw new ProbeError('请检查详情接口和视频编号')
        if (!detail.episodes[0]) throw new ProbeError('未找到播放地址，请检查源格式')
        next.episode = {
          label: detail.videoInfo?.episodes_names?.[0] || '首个分集',
          address: detail.episodes[0],
        }
        setResult({ ...next })
      }
      next.media = await probeMedia(next.episode.address, signal)
    } catch (error) {
      next.error = probeFailure(error)
    }
    if (!signal.aborted) setResult(next)
  }

  const steps = [
    { name: '搜索', summary: result?.hit?.title },
    { name: '详情', summary: result?.episode?.label },
    {
      name: '媒体',
      summary: result?.media && `${result.media.message} · ${result.media.elapsedMs} ms`,
    },
  ]

  return (
    <form className="min-w-0 space-y-4" onSubmit={diagnose}>
      <Select value={sourceId} onValueChange={setSourceId}>
        <SelectTrigger className="w-full [&>span]:truncate" aria-label="诊断视频源">
          <SelectValue placeholder="选择已启用的视频源" />
        </SelectTrigger>
        <SelectContent>
          {sources.map(entry => (
            <SelectItem key={entry.id} value={entry.id}>
              {entry.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Input
        aria-label="诊断关键词"
        placeholder="输入片名，例如你看过的影片"
        value={query}
        onChange={event => setQuery(event.target.value)}
      />
      {result && (
        <ol aria-live="polite" className="divide-y text-sm">
          {steps.map(({ name, summary }) => (
            <li key={name} className="flex items-start justify-between gap-4 py-2">
              <span className="shrink-0 font-medium">{name}</span>
              <span className="text-muted-foreground text-right break-all">
                {summary ?? (failedStep === name ? result.error || '检测中' : '等待检测')}
              </span>
            </li>
          ))}
        </ol>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {result?.error && (
          <Button type="button" variant="outline" onClick={() => setResult(undefined)}>
            重置
          </Button>
        )}
        <Button type="submit" disabled={!source || !query.trim() || busy}>
          {busy
            ? '诊断中'
            : result?.error
              ? `重试${failedStep}`
              : result?.media
                ? '重新诊断'
                : '开始诊断'}
        </Button>
      </div>
    </form>
  )
}

export function SourceDiagnostics({ sources }: { sources: VideoSource[] }) {
  const enabled = sources.filter(source => source.isEnabled)
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" disabled={!enabled.length}>
          诊断
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>视频源诊断</DialogTitle>
          <DialogDescription>
            用指定片名搜索，读取第一条结果的详情，再检测首个分集的媒体。关闭即可停止。
          </DialogDescription>
        </DialogHeader>
        <DiagnosticForm sources={enabled} />
      </DialogContent>
    </Dialog>
  )
}
