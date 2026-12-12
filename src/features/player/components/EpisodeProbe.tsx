import { useEffect, useRef, useState } from 'react'
import { createConcurrencyLimiter } from '@ouonnki/cms-core'
import { Button } from '@/shared/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/components/ui/popover'
import { useCmsClient } from '@/shared/hooks'
import { useApiStore } from '@/shared/store/apiStore'
import type { PlayerSourceOption } from '../hooks/useTmdbPlayback'
import { probeEpisode, type ProbeEpisode, type ProbeResult } from '../lib/episodeProbe'

const BATCH_SIZE = 4

interface Props extends ProbeEpisode {
  options: PlayerSourceOption[]
}

interface Line {
  option: PlayerSourceOption
  result?: ProbeResult
}

export function EpisodeProbe({ options, ...episode }: Props) {
  const client = useCmsClient()
  const sources = useApiStore(state => state.videoAPIs)
  const active = useRef<AbortController | null>(null)
  const [lines, setLines] = useState<Line[]>([])
  const [open, setOpen] = useState(false)
  const { current, currentSourceCode, currentVodId, selected, season, movie } = episode
  const pending = lines.some(line => !line.result)

  useEffect(() => {
    setOpen(false)
    setLines([])
    return () => active.current?.abort()
  }, [client, current, currentSourceCode, currentVodId, selected, season, movie, sources])

  const remaining = options.filter(
    option =>
      option.sourceCode !== currentSourceCode &&
      !lines.some(line => line.option.sourceCode === option.sourceCode),
  )
  function run(batch: PlayerSourceOption[], reset: boolean) {
    active.current?.abort()
    const controller = new AbortController()
    active.current = controller
    const { signal } = controller
    setLines(previous => [...(reset ? [] : previous), ...batch.map(option => ({ option }))])
    const limit = createConcurrencyLimiter(2)
    for (const option of batch) {
      void limit(async () => {
        if (signal.aborted) return
        const source = sources.find(candidate => candidate.id === option.sourceCode)
        const result = await probeEpisode(episode, option, source, client, signal)
        if (signal.aborted) return
        setLines(previous =>
          previous.map(line => (line.option === option ? { option, result } : line)),
        )
      })
    }
  }

  function start() {
    const source = sources.find(entry => entry.id === currentSourceCode)
    const currentLine: PlayerSourceOption = {
      sourceCode: currentSourceCode,
      sourceName: source?.name || '当前视频源',
      bestVodId: currentVodId,
      bestScore: 0,
      seasonHints: [],
    }
    const others = options.filter(option => option.sourceCode !== currentSourceCode)
    run([currentLine, ...others.slice(0, BATCH_SIZE - 1)], true)
  }

  return (
    <Popover
      open={open}
      onOpenChange={next => {
        setOpen(next)
        if (next) start()
        else active.current?.abort()
      }}
    >
      <PopoverTrigger asChild>
        <Button size="sm" variant="outline">
          检测本集线路
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label="本集线路检测"
        collisionPadding={12}
        className="max-h-[min(65dvh,var(--radix-popover-content-available-height))] w-80 max-w-[calc(100vw-2rem)] space-y-3 overflow-y-auto"
      >
        <div>
          <h3 className="text-sm font-medium">本集线路检测</h3>
          <p className="text-muted-foreground mt-1 text-xs">
            耗时仅反映本次媒体取样。关闭面板可停止检测。
          </p>
        </div>
        <ul aria-live="polite" className="divide-y">
          {lines.map(({ option, result }) => (
            <li key={option.sourceCode} className="space-y-1 py-2 text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="truncate font-medium">{option.sourceName}</span>
                <span className="text-muted-foreground shrink-0 text-xs">
                  {result?.match || '检测中'}
                </span>
              </div>
              {result && (
                <div className="text-muted-foreground flex justify-between gap-2 text-xs">
                  <span>{result.message}</span>
                  {result.elapsedMs !== undefined && (
                    <span className="shrink-0 tabular-nums">{result.elapsedMs} ms</span>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={pending} onClick={start}>
            重新检测
          </Button>
          {remaining.length > 0 && (
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() => run(remaining.slice(0, BATCH_SIZE), false)}
            >
              检测更多线路
            </Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
