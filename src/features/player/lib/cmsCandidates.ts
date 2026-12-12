import type { VideoSource } from '@ouonnki/cms-core'
import type { CmsCandidate } from '@/shared/types/video'
import type { PlayerSourceOption } from '../hooks/useTmdbPlayback'

export type { CmsPlaybackState } from '@/shared/types/video'

// 导航状态只提供候选标识。名称、接口和启用状态始终以本机配置为准。
export function getCmsPlaybackOptions(
  state: unknown,
  sources: VideoSource[],
  current: CmsCandidate,
): PlayerSourceOption[] {
  if (!state || typeof state !== 'object' || !('cmsCandidates' in state) || !Array.isArray(state.cmsCandidates)) {
    return []
  }
  const enabled = new Map(sources.filter(s => s.isEnabled).map(s => [s.id, s]))
  const options = new Map<string, PlayerSourceOption>()
  for (const candidate of state.cmsCandidates) {
    if (!candidate || typeof candidate.vodId !== 'string' || !candidate.vodId.trim()) continue
    const source = enabled.get(candidate.sourceCode)
    if (!source || (source.id === current.sourceCode && candidate.vodId !== current.vodId)) continue
    if (!options.has(source.id)) {
      options.set(source.id, {
        sourceCode: source.id,
        sourceName: source.name,
        bestVodId: candidate.vodId,
        bestScore: 0,
        seasonHints: [],
      })
    }
  }
  return options.has(current.sourceCode) ? [...options.values()] : []
}
