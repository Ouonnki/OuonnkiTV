import type { CmsClient, DetailResult, VideoSource } from '@ouonnki/cms-core'
import { probeFailure, probeMedia, runProbeStep } from '@/shared/lib/mediaProbe'
import type { PlayerSourceOption } from '../hooks/useTmdbPlayback'
import { resolveEpisodeSwitch } from './episodeSwitch'

export interface ProbeEpisode {
  current: DetailResult
  currentSourceCode: string
  currentVodId: string
  selected: number
  season: number | null
  movie: boolean
}

export interface ProbeResult {
  match: string
  message: string
  elapsedMs?: number
}

export async function probeEpisode(
  episode: ProbeEpisode,
  option: PlayerSourceOption,
  source: VideoSource | undefined,
  client: Pick<CmsClient, 'getDetail'>,
  signal: AbortSignal,
): Promise<ProbeResult> {
  const { current, selected, season, movie, currentSourceCode, currentVodId } = episode
  const isCurrent = option.sourceCode === currentSourceCode && option.bestVodId === currentVodId
  let address: string | undefined
  if (isCurrent) {
    address = current.episodes[selected]
  } else {
    if (!source?.isEnabled) return { match: '未核实', message: '视频源不可用' }
    let target: DetailResult
    try {
      target = await runProbeStep(signal, active =>
        client.getDetail(option.bestVodId, { ...source, retry: 0 }, active),
      )
    } catch (error) {
      return { match: '未核实', message: probeFailure(error) }
    }
    if (!target.success) return { match: '未核实', message: '读取详情失败' }
    const match = resolveEpisodeSwitch(current, target, selected, season, movie, option.seasonHints)
    if ('reason' in match) return { match: '未确认同集', message: match.reason }
    address = target.episodes[match.index]
  }

  const match = isCurrent ? '当前集' : '同集匹配'
  if (!address) return { match, message: '缺少播放地址' }
  try {
    return { match, ...(await probeMedia(address, signal)) }
  } catch (error) {
    return { match, message: probeFailure(error) }
  }
}
