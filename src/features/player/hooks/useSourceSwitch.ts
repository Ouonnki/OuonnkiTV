import { useCallback, useEffect, useRef, useState } from 'react'
import type { DetailResult, VideoSource, CmsClient } from '@ouonnki/cms-core'
import type { PlayerSourceOption } from './useTmdbPlayback'
import { resolveEpisodeSwitch } from '../lib/episodeSwitch'

interface SwitchTarget {
  option: PlayerSourceOption
  detail: DetailResult
}

interface SourceSwitchParams {
  routeKey: string
  current: DetailResult | null
  selected: number
  season: number | null
  movie: boolean
  client: CmsClient
  sources: VideoSource[]
  onSwitch: (target: SwitchTarget, index: number, resume: boolean) => void
  onError: (message: string) => void
}

export function useSourceSwitch({
  routeKey, current, selected, season, movie, client, sources, onSwitch, onError,
}: SourceSwitchParams) {
  const activeRequest = useRef<symbol | null>(null)
  const [checking, setChecking] = useState(false)
  const [choice, setChoice] = useState<(SwitchTarget & { reason: string }) | null>(null)

  // 换集、离开播放器或源配置变化后，旧请求不能触发跳转。
  useEffect(() => {
    setChoice(null)
    setChecking(false)
    return () => {
      activeRequest.current = null
    }
  }, [routeKey, current, sources, client, selected, season])

  const check = useCallback(async (option: PlayerSourceOption) => {
    const id = Symbol()
    activeRequest.current = id
    const source = sources.find(item => item.id === option.sourceCode && item.isEnabled)
    if (!current || !source) {
      setChecking(false)
      onError('视频源已不可用，请重新选择')
      return
    }
    setChecking(true)
    try {
      const detail = await client.getDetail(option.bestVodId, source)
      if (activeRequest.current !== id) return
      if (!detail.success || !detail.episodes.length) {
        onError('未能读取新视频源的剧集，已保留当前播放')
        return
      }
      const result = resolveEpisodeSwitch(current, detail, selected, season, movie, option.seasonHints)
      if ('reason' in result) {
        setChoice({ option, detail, reason: result.reason })
      } else {
        onSwitch({ option, detail }, result.index, true)
      }
    } catch {
      if (activeRequest.current === id) onError('换源失败，请稍后重试')
    } finally {
      if (activeRequest.current === id) setChecking(false)
    }
  }, [client, current, selected, season, movie, sources, onSwitch, onError])

  const choose = (index: number) => {
    if (choice && choice.detail.episodes[index]) onSwitch(choice, index, false)
    setChoice(null)
  }

  return { checking, check, choice, choose, dismiss: () => setChoice(null) }
}
