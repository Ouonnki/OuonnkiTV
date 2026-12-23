import { useEffect, useRef, useState } from 'react'
import type Artplayer from 'artplayer'
import type { CmsClient, DetailResult, VideoSource } from '@ouonnki/cms-core'
import type { PlayerSourceOption } from './useTmdbPlayback'
import { resolveEpisodeSwitch } from '../lib/episodeSwitch'
import { runProbeStep } from '@/shared/lib/mediaProbe'
import { classifyPlaybackError, failureHelp, type PlaybackFailure } from '../lib/playbackError'

export interface PlaybackTarget {
  sourceCode: string
  vodId: string
  index: number
  detail: DetailResult
}

interface RecoveryParams {
  art: Artplayer | null
  current: PlaybackTarget | null
  options: PlayerSourceOption[]
  sources: VideoSource[]
  client: Pick<CmsClient, 'getDetail'>
  season: number | null
  movie: boolean
  automatic: boolean
  retry: (position: number) => void
  switchTo: (target: PlaybackTarget, position: number) => void
}

type Phase = 'retrying' | 'failed' | 'checking' | 'switched' | 'unavailable' | 'restored'

interface Incident {
  cause: PlaybackFailure
  original: PlaybackTarget
  target: PlaybackTarget
  position: number
  phase: Phase
}

const sameTarget = (a: PlaybackTarget, b: PlaybackTarget) =>
  a.index === b.index && a.sourceCode === b.sourceCode && a.vodId === b.vodId

/** 断流时只消耗一次同源重试和一次同集切换，换播放器实例不重置这两个机会。 */
export function usePlaybackRecovery(params: RecoveryParams) {
  const { art, current, options } = params
  const [incident, setIncident] = useState<Incident | null>(null)
  const active = useRef<Incident | null>(null)
  const checking = useRef<AbortController | null>(null)
  const actions = useRef<{ fail: (cause: PlaybackFailure) => void; stable: () => void }>({
    fail: () => {}, stable: () => {},
  })

  function update(value: Incident | null) {
    if (value?.phase !== 'checking') {
      checking.current?.abort()
      checking.current = null
    }
    active.current = value
    setIncident(value)
  }

  const alternate = options.find(option =>
    option.sourceCode !== current?.sourceCode &&
    params.sources.some(s => s.id === option.sourceCode && s.isEnabled),
  )

  async function tryAlternate(previous: Incident) {
    const source = params.sources.find(s => s.id === alternate?.sourceCode && s.isEnabled)
    if (!alternate || !source) return
    const pending: Incident = { ...previous, phase: 'checking' }
    update(pending)
    const controller = new AbortController()
    checking.current = controller
    const detail = await runProbeStep(controller.signal, signal =>
      params.client.getDetail(alternate.bestVodId, { ...source, retry: 0 }, signal),
    ).catch(() => null)
    if (active.current !== pending) return
    if (detail?.success && detail.episodes.length) {
      const match = resolveEpisodeSwitch(
        previous.target.detail, detail, previous.target.index, params.season, params.movie, alternate.seasonHints,
      )
      if ('index' in match) {
        const target = { detail, index: match.index, sourceCode: source.id, vodId: alternate.bestVodId }
        update({ ...pending, phase: 'switched', target })
        params.switchTo(target, pending.position)
        return
      }
    }
    update({ ...pending, phase: 'unavailable' })
  }

  useEffect(() => {
    // 手动选集、选源或离开本片后，未完成的探测不能再切走用户当前的视频。
    if (active.current && (
      (active.current.phase === 'checking' && !current) ||
      (current && !sameTarget(current, active.current.target) && active.current.phase !== 'switched' && active.current.phase !== 'restored')
    )) {
      update(null)
    }
    actions.current = {
      fail(cause) {
        if (!art || !current) return
        const previous = active.current
        const position = art.currentTime || previous?.position || 0
        if (!previous) {
          // 首次加载失败且从未播放过时保留手动重试入口。
          const interrupted = position > 0 || art.video.played.length > 0
          update({ original: current, target: current, position, cause, phase: interrupted ? 'retrying' : 'failed' })
          if (interrupted) params.retry(position)
        } else if (previous.phase === 'retrying' && params.automatic && alternate) {
          void tryAlternate({ ...previous, position, cause })
        } else if (previous.phase !== 'checking') {
          update({ ...previous, phase: 'failed', position, cause })
        }
      },
      stable() {
        if (active.current) update(null)
      },
    }
  })

  useEffect(() => {
    if (active.current?.phase === 'checking') update(null)
    return () => {
      checking.current?.abort()
    }
  }, [params.client, params.sources])

  useEffect(() => () => {
    active.current = null
  }, [])

  useEffect(() => {
    if (!art) return
    const video = art.video
    let reported = false
    let stallTimer: number | undefined
    let stableTimer: number | undefined
    const clear = () => {
      window.clearTimeout(stallTimer)
      window.clearTimeout(stableTimer)
    }
    const fail = (event?: Event) => {
      clear()
      if (reported) return
      reported = true
      const data = event instanceof CustomEvent ? event.detail : undefined
      actions.current.fail(classifyPlaybackError(video.error?.code, event ? data?.type : 'networkError', data?.details))
    }
    const wait = () => {
      clear()
      if (!video.paused && !video.seeking) {
        const time = video.currentTime
        stallTimer = window.setTimeout(() => {
          if (!video.paused && video.currentTime === time) fail()
        }, 15000)
      }
    }
    const playing = () => {
      clear()
      reported = false
      // 播放器自行恢复时立即撤掉失败遮罩，不必等十秒稳定计时。
      if (active.current?.phase === 'failed' || active.current?.phase === 'unavailable') {
        actions.current.stable()
      }
      const time = video.currentTime
      stableTimer = window.setTimeout(() => {
        if (video.currentTime > time && !video.paused) actions.current.stable()
      }, 10000)
    }
    video.addEventListener('error', fail)
    video.addEventListener('hls-fatal-error', fail)
    video.addEventListener('waiting', wait)
    video.addEventListener('playing', playing)
    video.addEventListener('pause', clear)
    return () => {
      clear()
      video.removeEventListener('error', fail)
      video.removeEventListener('hls-fatal-error', fail)
      video.removeEventListener('waiting', wait)
      video.removeEventListener('playing', playing)
      video.removeEventListener('pause', clear)
    }
  }, [art])

  const canUndo = incident && !sameTarget(incident.original, incident.target)
  return {
    phase: incident?.phase,
    help: incident?.phase === 'failed' ? failureHelp[incident.cause] : undefined,
    cancel: () => update(null),
    retry: () => {
      if (!incident) return
      update({ ...incident, phase: canUndo ? 'switched' : 'retrying' })
      params.retry(incident.position)
    },
    switchSource: incident && alternate && !canUndo && incident.phase === 'failed'
      ? () => void tryAlternate(incident) : undefined,
    undo: canUndo ? () => {
      update({ ...incident, target: incident.original, phase: 'restored' })
      params.switchTo(incident.original, art?.currentTime || incident.position)
    } : undefined,
  }
}
