import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { createPortal } from 'react-dom'
import Artplayer from 'artplayer'
import type Hls from 'hls.js'

// 速度菜单上限默认为 2x，按要求扩展到 5x（0.5 步进）
Artplayer.PLAYBACK_RATE = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5]
import type { HlsConfig } from 'hls.js'
import { ChevronDown, X } from 'lucide-react'
import { type DetailResult } from '@ouonnki/cms-core'
import { createM3u8Processor, createHlsLoaderClass } from '@ouonnki/cms-core/m3u8'
import { Button } from '@/shared/components/ui/button'
import { VideoSourceEmpty } from '@/shared/components/common/VideoSourceEmpty'
import { NO_SOURCE_ERROR, TmdbDetailFailure } from '@/features/media/components'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/shared/components/ui/collapsible'
import { ScrollArea } from '@/shared/components/ui/scroll-area'
import { Spinner } from '@/shared/components/ui/spinner'
import { useApiStore } from '@/shared/store/apiStore'
import { useViewingHistoryStore } from '@/shared/store/viewingHistoryStore'
import { useSettingStore } from '@/shared/store/settingStore'
import { useDocumentTitle, useCmsClient } from '@/shared/hooks'
import { useTmdbEnabled } from '@/shared/hooks/useTmdbMode'
import { cn } from '@/shared/lib/utils'
import { buildCmsPlayPath, buildTmdbDetailPath, buildTmdbPlayPath } from '@/shared/lib/routes'
import { isTmdbHistoryItem } from '@/shared/lib/viewingHistory'
import { isLegacySourceCode, resolvePlaybackSource } from '@/shared/lib/subscriptionSources'
import { detailSeason, episodeNames, resolveHistoryEpisode, sameEpisodeLabel } from '../lib/episodeSwitch'
import { getCmsPlaybackOptions } from '../lib/cmsCandidates'
import { useSourceSwitch } from '../hooks/useSourceSwitch'
import { SourceEpisodeDialog } from './SourceEpisodeDialog'
import { EpisodeProbe } from './EpisodeProbe'
import { EpisodeSkip } from './EpisodeSkip'
import { usePlaybackRecovery, type PlaybackTarget } from '../hooks/usePlaybackRecovery'
import { getBackdropUrl } from '@/shared/lib/tmdb'
import { useFavoritesStore } from '@/features/favorites/store/favoritesStore'
import type { TmdbMediaItem, TmdbMediaType } from '@/shared/types/tmdb'
import type { ViewingHistoryItem } from '@/shared/types'
import type { VideoItem } from '@/shared/types/video'
import { useTmdbRecommendations } from '@/shared/hooks/useTmdb'
import { toast } from 'sonner'
import _ from 'lodash'
import {
  PlayerEpisodePanel,
  PlayerErrorState,
  PlayerHeroSection,
  PlayerInfoAndRecommendations,
  PlayerLoadingSkeleton,
} from '@/features/player/components'
import { useEpisodePagination, useMobilePlayerGestures, useTmdbPlayback } from '@/features/player/hooks'
import {
  buildTmdbSelectionScopeKey,
  computeMiniPlayerRect,
  derivePlayerViewState,
  getNextTmdbSelectionLock,
  resolvePlayerSelection,
  shouldFallbackEpisodeToFirst,
  type TmdbSelectionLock,
  validatePlayerRoute,
} from '@/features/player/lib'

interface ArtplayerWithHls extends Artplayer {
  hls?: Hls
}

interface PlayerRouteParams {
  [key: string]: string | undefined
  type?: string
  tmdbId?: string
  sourceCode?: string
  vodId?: string
}

interface PlayerTransientNotice {
  id: string
  message: string
  duration: number
  progress: number
}

const m3u8Processor = createM3u8Processor({ filterAds: true })
type HlsConstructor = typeof import('hls.js')['default']
const BETTER_SOURCE_NOTICE_DURATION = 8000

let hlsConstructorPromise: Promise<HlsConstructor> | null = null
let customHlsLoaderClass: ReturnType<typeof createHlsLoaderClass> | null = null

const getHlsConstructor = async (): Promise<HlsConstructor> => {
  if (!hlsConstructorPromise) {
    hlsConstructorPromise = import('hls.js/dist/hls.light.mjs')
      .then(module => module.default as HlsConstructor)
      .catch(error => {
        hlsConstructorPromise = null
        throw error
      })
  }

  return hlsConstructorPromise
}

const getCustomHlsLoaderClass = (HlsClass: HlsConstructor) => {
  if (!customHlsLoaderClass) {
    customHlsLoaderClass = createHlsLoaderClass({
      m3u8Processor,
      Hls: HlsClass,
    })
  }

  return customHlsLoaderClass
}

const parseEpisodeIndex = (value: string | null): number => {
  const parsed = Number.parseInt(value || '0', 10)
  return Number.isNaN(parsed) || parsed < 0 ? 0 : parsed
}

const parsePositiveNumber = (value: string | null): number | null => {
  const parsed = Number.parseInt(value || '', 10)
  if (Number.isNaN(parsed) || parsed <= 0) {
    return null
  }
  return parsed
}

const formatDurationLabel = (seconds: number): string => {
  const safe = Math.max(0, Math.floor(seconds))
  const mins = Math.floor(safe / 60)
  const secs = safe % 60
  return `${mins}:${secs.toString().padStart(2, '0')}`
}

const buildDetailRequestKey = (sourceCode: string, vodId: string) => `${sourceCode}::${vodId}`

const isTouchDevice = () =>
  window.matchMedia('(hover: none) and (pointer: coarse)').matches || navigator.maxTouchPoints > 0

const stripHtmlTags = (value: string) => {
  const stripped = value
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim()

  return stripped
}

const matchesTmdbHistory = (
  item: ViewingHistoryItem,
  mediaType: TmdbMediaType,
  tmdbId: number,
  seasonNumber: number | null,
) => {
  if (!isTmdbHistoryItem(item)) return false
  if (item.tmdbMediaType !== mediaType || item.tmdbId !== tmdbId) return false
  if (mediaType === 'tv') {
    return (item.tmdbSeasonNumber ?? null) === seasonNumber
  }
  return true
}

export default function UnifiedPlayer() {
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const { type = '', tmdbId = '', sourceCode: routeSourceCode = '', vodId: routeVodId = '' } =
    useParams<PlayerRouteParams>()

  const cmsClient = useCmsClient()
  const tmdbEnabled = useTmdbEnabled()
  const { videoAPIs, adFilteringEnabled } = useApiStore()
  const { addViewingHistory, viewingHistory } = useViewingHistoryStore()
  const { playback } = useSettingStore()

  const viewingHistoryRef = useRef(viewingHistory)
  const playbackRef = useRef(playback)
  const pendingSeekRef = useRef<number | null>(null)
  const pendingPlayRef = useRef(false)
  const [retryVersion, setRetryVersion] = useState(0)
  const detailRequestSeqRef = useRef(0)
  const preparedSwitch = useRef<{ key: string; result: DetailResult; position: number; play: boolean } | null>(null)
  const tmdbSelectionLockRef = useRef<TmdbSelectionLock | null>(null)

  useEffect(() => {
    viewingHistoryRef.current = viewingHistory
    playbackRef.current = playback
  }, [playback, viewingHistory])

  const querySourceCode = searchParams.get('source') || ''
  const queryVodId = searchParams.get('id') || ''
  const querySeasonNumber = parsePositiveNumber(searchParams.get('season'))
  const episodeIndexParam = searchParams.get('ep')

  const routeValidation = useMemo(
    () =>
      validatePlayerRoute({
        type,
        tmdbId,
        sourceCode: routeSourceCode,
        vodId: routeVodId,
      }),
    [routeSourceCode, routeVodId, tmdbId, type],
  )
  const isTmdbRoute = routeValidation.isValid && routeValidation.mode === 'tmdb'
  const isCmsRoute = routeValidation.isValid && routeValidation.mode === 'cms'
  const routeError = routeValidation.isValid ? null : routeValidation.message
  const tmdbMediaType: TmdbMediaType | null =
    routeValidation.isValid && routeValidation.mode === 'tmdb' ? routeValidation.tmdbMediaType : null
  const parsedTmdbId =
    routeValidation.isValid && routeValidation.mode === 'tmdb' ? routeValidation.tmdbId : 0

  const tmdbPlayback = useTmdbPlayback({
    enabled: isTmdbRoute,
    mediaType: tmdbMediaType,
    tmdbId: parsedTmdbId,
    querySourceCode,
    querySeasonNumber,
  })

  const { recommendations: fallbackRecommendations } = useTmdbRecommendations()
  const toggleCmsFavorite = useFavoritesStore(state => state.toggleCmsFavorite)
  const toggleTmdbFavorite = useFavoritesStore(state => state.toggleTmdbFavorite)

  const [loadedDetail, setLoadedDetail] = useState<{ key: string; result: DetailResult } | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [transientNotices, setTransientNotices] = useState<PlayerTransientNotice[]>([])
  const [dismissedBetterNoticeKeys, setDismissedBetterNoticeKeys] = useState<string[]>([])
  const [betterNoticeProgress, setBetterNoticeProgress] = useState(100)
  const [activeRightPanel, setActiveRightPanel] = useState<'episode' | 'source' | 'season' | null>('episode')
  const [gestureVolumeLevel, setGestureVolumeLevel] = useState<number | null>(null)
  const [gestureSeekPreviewTime, setGestureSeekPreviewTime] = useState<number | null>(null)
  const [activeArt, setActiveArt] = useState<Artplayer | null>(null)
  const requestedEpisode = parseEpisodeIndex(episodeIndexParam)
  const historyEpisodeName = searchParams.get('episodeName')
  const noticeTimersRef = useRef<Map<string, number>>(new Map())
  const noticeAnimationFramesRef = useRef<Map<string, number>>(new Map())
  const betterNoticeTimerRef = useRef<number | null>(null)
  const betterNoticeAnimationFrameRef = useRef<number | null>(null)
  const gestureVolumeTimerRef = useRef<number | null>(null)

  const showPlayerNotice = useCallback((message: string, duration = 2200) => {
    const noticeId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

    setTransientNotices(prev => [...prev, { id: noticeId, message, duration, progress: 100 }])

    const firstFrame = window.requestAnimationFrame(() => {
      const secondFrame = window.requestAnimationFrame(() => {
        setTransientNotices(prev =>
          prev.map(notice => (notice.id === noticeId ? { ...notice, progress: 0 } : notice)),
        )
        noticeAnimationFramesRef.current.delete(noticeId)
      })
      noticeAnimationFramesRef.current.set(noticeId, secondFrame)
    })
    noticeAnimationFramesRef.current.set(noticeId, firstFrame)

    const timerId = window.setTimeout(() => {
      setTransientNotices(prev => prev.filter(notice => notice.id !== noticeId))
      noticeTimersRef.current.delete(noticeId)
      const frameId = noticeAnimationFramesRef.current.get(noticeId)
      if (frameId) {
        window.cancelAnimationFrame(frameId)
        noticeAnimationFramesRef.current.delete(noticeId)
      }
    }, duration)
    noticeTimersRef.current.set(noticeId, timerId)
  }, [])

  useEffect(() => {
    const noticeTimers = noticeTimersRef.current
    const noticeAnimationFrames = noticeAnimationFramesRef.current

    return () => {
      noticeTimers.forEach(timerId => window.clearTimeout(timerId))
      noticeTimers.clear()
      noticeAnimationFrames.forEach(frameId => window.cancelAnimationFrame(frameId))
      noticeAnimationFrames.clear()
      if (betterNoticeTimerRef.current) {
        window.clearTimeout(betterNoticeTimerRef.current)
        betterNoticeTimerRef.current = null
      }
      if (betterNoticeAnimationFrameRef.current) {
        window.cancelAnimationFrame(betterNoticeAnimationFrameRef.current)
        betterNoticeAnimationFrameRef.current = null
      }
      if (gestureVolumeTimerRef.current) {
        window.clearTimeout(gestureVolumeTimerRef.current)
      }
    }
  }, [])

  const playerOverlayContainer = activeArt?.template?.$player ?? null
  const seekPreviewOverlay =
    gestureSeekPreviewTime !== null ? (
      <div className="pointer-events-none absolute top-3 left-3 z-[160]">
        <div className="rounded-md border border-white/15 bg-black/65 px-2.5 py-1.5 text-xs text-white shadow-lg backdrop-blur-sm">
          预览 {formatDurationLabel(gestureSeekPreviewTime)}
        </div>
      </div>
    ) : null
  const volumeOverlay =
    gestureVolumeLevel !== null ? (
      <div className="pointer-events-none absolute top-3 left-1/2 z-[160] w-[min(52vw,300px)] -translate-x-1/2">
        <div className="rounded-full border border-white/15 bg-black/70 px-2.5 py-2 shadow-lg backdrop-blur-sm">
          <div className="mb-1 text-center text-xs text-white">{Math.round(gestureVolumeLevel * 100)}%</div>
          <div className="h-1.5 overflow-hidden rounded-full bg-white/20">
            <div
              className="h-full rounded-full bg-white transition-[width] duration-75"
              style={{ width: `${Math.round(gestureVolumeLevel * 100)}%` }}
            />
          </div>
        </div>
      </div>
    ) : null

  const currentTmdbSelectionScopeKey = buildTmdbSelectionScopeKey(tmdbMediaType, parsedTmdbId, querySeasonNumber)
  const { resolvedSourceCode, resolvedVodId, hasExplicitTmdbSelection } = resolvePlayerSelection({
    isCmsRoute,
    isTmdbRoute,
    routeSourceCode,
    routeVodId,
    querySourceCode,
    queryVodId,
    tmdbResolvedSourceCode: tmdbPlayback.resolvedSourceCode,
    tmdbResolvedVodId: tmdbPlayback.resolvedVodId,
    currentScopeKey: currentTmdbSelectionScopeKey,
    lock: tmdbSelectionLockRef.current,
  })
  const canUseTmdbHistory = Boolean(
    isTmdbRoute && tmdbMediaType && Number.isInteger(parsedTmdbId) && parsedTmdbId > 0,
  )
  const tmdbSeasonNumberForHistory =
    tmdbMediaType === 'tv' ? (tmdbPlayback.selectedSeasonNumber ?? querySeasonNumber ?? null) : null
  const cmsFavoriteActive = useFavoritesStore(state =>
    isCmsRoute && resolvedVodId && resolvedSourceCode
      ? state.isCmsFavorited(resolvedVodId, resolvedSourceCode)
      : false,
  )
  const tmdbFavoriteActive = useFavoritesStore(state =>
    isTmdbRoute && tmdbMediaType && parsedTmdbId > 0
      ? state.isTmdbFavorited(parsedTmdbId, tmdbMediaType)
      : false,
  )

  const favoriteSourceName = useFavoritesStore(state =>
    isLegacySourceCode(resolvedSourceCode)
      ? state.getCmsFavorite(resolvedVodId, resolvedSourceCode)?.media.sourceName
      : undefined,
  )
  const sourceConfig = useMemo(() => {
    const historyName = isLegacySourceCode(resolvedSourceCode)
      ? viewingHistory.find(item => item.sourceCode === resolvedSourceCode && item.vodId === resolvedVodId)?.sourceName
      : undefined
    if (favoriteSourceName && historyName && favoriteSourceName !== historyName) return undefined
    return resolvePlaybackSource(videoAPIs, resolvedSourceCode, favoriteSourceName || historyName)
  }, [favoriteSourceName, resolvedSourceCode, resolvedVodId, videoAPIs, viewingHistory])
  const detailKey = buildDetailRequestKey(resolvedSourceCode, resolvedVodId)
  // 路由更新早于详情加载时，不允许用旧分集列表启动新源或触发越界回退。
  const detail = sourceConfig && loadedDetail?.key === detailKey ? loadedDetail.result : null
  const cmsOptions = useMemo(
    () => isCmsRoute
      ? getCmsPlaybackOptions(location.state, videoAPIs, { sourceCode: resolvedSourceCode, vodId: resolvedVodId })
      : [],
    [isCmsRoute, location.state, resolvedSourceCode, resolvedVodId, videoAPIs],
  )
  const hasCmsChoices = cmsOptions.length > 1
  const playbackState = hasCmsChoices ? location.state : null

  useEffect(() => {
    if (!isTmdbRoute) {
      tmdbSelectionLockRef.current = null
      return
    }

    tmdbSelectionLockRef.current = getNextTmdbSelectionLock({
      isTmdbRoute,
      currentScopeKey: currentTmdbSelectionScopeKey,
      querySourceCode,
      queryVodId,
      tmdbResolvedSourceCode: tmdbPlayback.resolvedSourceCode,
      tmdbResolvedVodId: tmdbPlayback.resolvedVodId,
      lock: tmdbSelectionLockRef.current,
    })
  }, [
    currentTmdbSelectionScopeKey,
    isTmdbRoute,
    querySourceCode,
    queryVodId,
    tmdbPlayback.resolvedSourceCode,
    tmdbPlayback.resolvedVodId,
  ])

  const buildCurrentPlayPath = useCallback(
    (
      episodeIndex: number,
      options?: {
        sourceCode?: string
        vodId?: string
        seasonNumber?: number
      },
    ) => {
      if (isCmsRoute) {
        return buildCmsPlayPath(options?.sourceCode || routeSourceCode, options?.vodId || routeVodId, episodeIndex)
      }

      if (isTmdbRoute && tmdbMediaType) {
        return buildTmdbPlayPath(tmdbMediaType, parsedTmdbId, {
          sourceCode: options?.sourceCode || resolvedSourceCode,
          vodId: options?.vodId || resolvedVodId,
          episodeIndex,
          seasonNumber: options?.seasonNumber ?? tmdbPlayback.selectedSeasonNumber ?? undefined,
        })
      }

      return buildCmsPlayPath(resolvedSourceCode, resolvedVodId, episodeIndex)
    },
    [
      isCmsRoute,
      isTmdbRoute,
      resolvedSourceCode,
      resolvedVodId,
      routeSourceCode,
      routeVodId,
      parsedTmdbId,
      tmdbMediaType,
      tmdbPlayback.selectedSeasonNumber,
    ],
  )

  useEffect(() => {
    if (!location.pathname.startsWith('/play/')) return
    if (!isTmdbRoute || !tmdbMediaType) return
    if (tmdbPlayback.tmdbLoading) return
    if (!tmdbPlayback.playlist.searched) return

    if (!resolvedSourceCode || !resolvedVodId) return

    const currentSeason = parsePositiveNumber(searchParams.get('season'))
    const targetSeason = tmdbPlayback.selectedSeasonNumber || null
    const episodeFromUrl = parseEpisodeIndex(episodeIndexParam)

    const sourceUnchanged = querySourceCode === resolvedSourceCode
    const vodUnchanged = queryVodId === resolvedVodId
    const seasonUnchanged = currentSeason === targetSeason

    if (sourceUnchanged && vodUnchanged && seasonUnchanged) return

    navigate(
      buildTmdbPlayPath(tmdbMediaType, parsedTmdbId, {
        sourceCode: resolvedSourceCode,
        vodId: resolvedVodId,
        episodeIndex: episodeFromUrl,
        seasonNumber: targetSeason || undefined,
      }),
      { replace: true },
    )
  }, [
    isTmdbRoute,
    querySourceCode,
    queryVodId,
    episodeIndexParam,
    location.pathname,
    navigate,
    searchParams,
    parsedTmdbId,
    tmdbMediaType,
    tmdbPlayback.playlist.searched,
    resolvedSourceCode,
    resolvedVodId,
    tmdbPlayback.selectedSeasonNumber,
    tmdbPlayback.tmdbLoading,
  ])

  useEffect(() => {
    const requestSeq = detailRequestSeqRef.current + 1
    detailRequestSeqRef.current = requestSeq
    let disposed = false
    const canCommit = () => !disposed && detailRequestSeqRef.current === requestSeq

    const fetchVideoDetail = async () => {
      if (routeError) {
        if (!canCommit()) return
        setLoadedDetail(null)
        setLoading(false)
        setError(routeError)
        return
      }

      const hasResolvedTmdbSelection = Boolean(resolvedSourceCode && resolvedVodId)
      const shouldWaitForTmdbSelection =
        isTmdbRoute &&
        !hasExplicitTmdbSelection &&
        !hasResolvedTmdbSelection &&
        (tmdbPlayback.tmdbLoading || tmdbPlayback.playlist.loading || !tmdbPlayback.playlist.searched)

      if (shouldWaitForTmdbSelection) {
        if (!canCommit()) return
        setLoading(true)
        setError(null)
        return
      }

      if (!resolvedSourceCode || !resolvedVodId) {
        if (isTmdbRoute && tmdbPlayback.playlist.searched) {
          if (!canCommit()) return
          setLoadedDetail(null)
          setLoading(false)
          setError('没有匹配到可播放资源，请返回详情页重新匹配')
          return
        }

        if (!canCommit()) return
        setLoadedDetail(null)
        setLoading(false)
        setError('缺少必要的播放参数')
        return
      }

      if (detail) return

      if (!canCommit()) return
      setLoading(true)
      setError(null)

      try {
        if (!sourceConfig) {
          throw new Error('未找到对应视频源配置，请检查源设置')
        }

        const prepared = preparedSwitch.current
        preparedSwitch.current = null
        const cached = prepared?.key === detailKey ? prepared : null
        const response = cached?.result ?? (await cmsClient.getDetail(resolvedVodId, sourceConfig))
        if (!canCommit()) return
        if (response.success && response.episodes && response.episodes.length > 0) {
          pendingSeekRef.current = cached?.position ?? null
          pendingPlayRef.current = cached?.play ?? false
          setLoadedDetail({ key: detailKey, result: response })
          setError(null)
          return
        }

        throw new Error(response.error || '获取视频详情失败')
      } catch (fetchError) {
        if (!canCommit()) return
        console.warn('获取视频详情失败:', fetchError)
        setLoadedDetail(null)
        setError(fetchError instanceof Error ? fetchError.message : '获取视频详情失败')
      } finally {
        if (canCommit()) {
          setLoading(false)
        }
      }
    }

    void fetchVideoDetail()

    return () => {
      disposed = true
    }
  }, [
    cmsClient,
    detail,
    detailKey,
    hasExplicitTmdbSelection,
    isTmdbRoute,
    routeError,
    resolvedSourceCode,
    resolvedVodId,
    sourceConfig,
    tmdbPlayback.playlist.loading,
    tmdbPlayback.playlist.searched,
    tmdbPlayback.tmdbLoading,
  ])

  const episodes = useMemo(() => detail ? episodeNames(detail) : [], [detail])
  const selectedEpisode = resolveHistoryEpisode(episodes, requestedEpisode, historyEpisodeName)

  useEffect(() => {
    if (!shouldFallbackEpisodeToFirst(episodes.length, selectedEpisode)) return

    pendingSeekRef.current = null
    const nextEpisode = 0
    navigate(buildCurrentPlayPath(nextEpisode), { replace: true, state: playbackState })
  }, [buildCurrentPlayPath, episodes.length, navigate, playbackState, selectedEpisode])

  const episodePagination = useEpisodePagination({
    episodes,
    selectedEpisode,
    defaultDescOrder: playback.defaultEpisodeOrder === 'desc',
  })

  const episodeProgressMap = useMemo(() => {
    if (!playback.isViewingHistoryVisible || !resolvedSourceCode || !resolvedVodId) return null

    const appendProgress = (
      targetMap: Map<number, { progress: number; timestamp: number }>,
      item: ViewingHistoryItem,
    ) => {
      const index = resolveHistoryEpisode(episodes, item.episodeIndex, item.episodeName)
      if (index < 0) return
      const progress =
        item.duration > 0 ? Math.min(100, Math.max(0, (item.playbackPosition / item.duration) * 100)) : 0
      const previous = targetMap.get(index)

      if (!previous || item.timestamp > previous.timestamp) {
        targetMap.set(index, { progress, timestamp: item.timestamp })
      }
    }

    if (canUseTmdbHistory && tmdbMediaType) {
      const tmdbMap = new Map<number, { progress: number; timestamp: number }>()
      const cmsFallbackMap = new Map<number, { progress: number; timestamp: number }>()

      for (const item of viewingHistory) {
        if (matchesTmdbHistory(item, tmdbMediaType, parsedTmdbId, tmdbSeasonNumberForHistory)) {
          appendProgress(tmdbMap, item)
          continue
        }

        if (
          item.recordType === 'cms' &&
          item.sourceCode === resolvedSourceCode &&
          item.vodId === resolvedVodId
        ) {
          appendProgress(cmsFallbackMap, item)
        }
      }

      const merged = new Map<number, number>()
      tmdbMap.forEach((value, episodeIndex) => {
        merged.set(episodeIndex, value.progress)
      })
      cmsFallbackMap.forEach((value, episodeIndex) => {
        if (!merged.has(episodeIndex)) {
          merged.set(episodeIndex, value.progress)
        }
      })

      return merged
    }

    const map = new Map<number, { progress: number; timestamp: number }>()
    for (const item of viewingHistory) {
      if (item.sourceCode === resolvedSourceCode && item.vodId === resolvedVodId) {
        appendProgress(map, item)
      }
    }

    const normalized = new Map<number, number>()
    map.forEach((value, episodeIndex) => {
      normalized.set(episodeIndex, value.progress)
    })
    return normalized
  }, [
    canUseTmdbHistory,
    episodes,
    parsedTmdbId,
    playback.isViewingHistoryVisible,
    resolvedSourceCode,
    resolvedVodId,
    tmdbMediaType,
    tmdbSeasonNumberForHistory,
    viewingHistory,
  ])

  const playerRef = useRef<Artplayer | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  // 键盘用户无法操作 Artplayer 控件（均为 div），在容器上转发常用快捷键。
  const handlePlayerKeyDown = useCallback((event: KeyboardEvent<HTMLDivElement>) => {
    const art = playerRef.current
    if (
      !art ||
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.shiftKey
    ) {
      return
    }

    // 播放器内若有输入控件聚焦，不劫持按键。
    if (
      event.target instanceof HTMLElement &&
      event.target.closest('input, textarea, select, [contenteditable="true"]')
    ) {
      return
    }

    // 点击过播放器后 Artplayer 自带热键生效（空格、方向键），交给它处理避免重复。
    const artHotkeyActive = art.isFocus
    const consume = () => {
      event.preventDefault()
      event.stopPropagation()
    }

    switch (event.key) {
      case 'Enter':
        consume()
        if (!event.repeat) art.toggle()
        return
      case ' ':
        if (artHotkeyActive) return
        consume()
        if (!event.repeat) art.toggle()
        return
      default:
        return
    }
  }, [])
  const handleVolumeGestureChange = useCallback((volume: number) => {
    if (gestureVolumeTimerRef.current) {
      window.clearTimeout(gestureVolumeTimerRef.current)
      gestureVolumeTimerRef.current = null
    }
    setGestureVolumeLevel(volume)
  }, [])
  const handleVolumeGestureEnd = useCallback(() => {
    if (gestureVolumeTimerRef.current) {
      window.clearTimeout(gestureVolumeTimerRef.current)
    }
    gestureVolumeTimerRef.current = window.setTimeout(() => {
      setGestureVolumeLevel(null)
      gestureVolumeTimerRef.current = null
    }, 360)
  }, [])
  const handleSeekGesturePreviewChange = useCallback((previewTime: number) => {
    setGestureSeekPreviewTime(previewTime)
  }, [])
  const handleSeekGesturePreviewEnd = useCallback(() => {
    setGestureSeekPreviewTime(null)
  }, [])

  const mobileGestureConfig = useMemo(
    () => ({
      longPressPlaybackRate: Math.max(1, Math.min(5, playback.longPressPlaybackRate)),
    }),
    [playback.longPressPlaybackRate],
  )

  useMobilePlayerGestures({
    art: activeArt,
    enabled: playback.isMobileGestureEnabled,
    config: mobileGestureConfig,
    onVolumeGestureChange: handleVolumeGestureChange,
    onVolumeGestureEnd: handleVolumeGestureEnd,
    onSeekGesturePreviewChange: handleSeekGesturePreviewChange,
    onSeekGesturePreviewEnd: handleSeekGesturePreviewEnd,
  })

  useEffect(() => {
    if (!detail?.episodes || !detail.episodes[selectedEpisode] || !containerRef.current) return

    if (playerRef.current && playerRef.current.destroy) {
      playerRef.current.destroy(false)
    }

    const isMobileDevice = isTouchDevice()

    const nextEpisode = () => {
      if (!playbackRef.current.isAutoPlayEnabled) return

      if (selectedEpisode < episodes.length - 1) {
        const nextIndex = selectedEpisode + 1
        navigate(buildCurrentPlayPath(nextIndex), { replace: true, state: playbackState })
        showPlayerNotice(`即将播放下一集: ${episodes[nextIndex]}`)
      }
    }

    const art = new Artplayer({
      container: containerRef.current,
      url: detail.episodes[selectedEpisode],
      volume: playbackRef.current.defaultVolume,
      isLive: false,
      muted: false,
      autoplay: false,
      pip: playbackRef.current.isPipEnabled,
      autoSize: false,
      autoMini: false, // 内置 autoMini 监听 window.scroll，在 ScrollArea 布局下失效，改用手动实现
      screenshot: playbackRef.current.isScreenshotEnabled,
      setting: true,
      loop: playbackRef.current.isLoopEnabled,
      flip: true,
      playbackRate: true,
      aspectRatio: true,
      fullscreen: true,
      fullscreenWeb: !isMobileDevice,
      lock: isMobileDevice,
      gesture: false,
      fastForward: false,
      subtitleOffset: true,
      miniProgressBar: true,
      mutex: true,
      backdrop: true,
      playsInline: true,
      airplay: !isMobileDevice,
      theme: playbackRef.current.playerThemeColor,
      lang: 'zh-cn',
      moreVideoAttr: {
        crossOrigin: 'anonymous',
      },
      customType: {
        m3u8: function (video: HTMLMediaElement, url: string, art: Artplayer) {
          const artWithHls = art as ArtplayerWithHls
          void (async () => {
            try {
              const HlsClass = await getHlsConstructor()
              if (playerRef.current !== art) return

              if (HlsClass.isSupported()) {
                if (artWithHls.hls) artWithHls.hls.destroy()
                const hlsConfig: Partial<HlsConfig> = adFilteringEnabled
                  ? {
                      loader: getCustomHlsLoaderClass(HlsClass) as unknown as typeof HlsClass.DefaultConfig.loader,
                    }
                  : {}
                const hls = new HlsClass(hlsConfig)
                hls.on(HlsClass.Events.ERROR, (_, data) => {
                  if (data.fatal && playerRef.current === art && artWithHls.hls === hls) {
                    video.dispatchEvent(new CustomEvent('hls-fatal-error', {
                      detail: { type: data.type, details: data.details },
                    }))
                  }
                })
                hls.loadSource(url)
                hls.attachMedia(video)
                artWithHls.hls = hls
                art.on('destroy', () => hls.destroy())
              } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
                video.src = url
              } else {
                art.notice.show = '请更新浏览器或 Android System WebView 后再播放'
                video.dispatchEvent(new CustomEvent('hls-fatal-error', { detail: { type: 'unsupported' } }))
              }
            } catch (loadError) {
              console.error('加载 HLS 播放内核失败:', loadError)
              if (video.canPlayType('application/vnd.apple.mpegurl')) {
                video.src = url
              } else {
                art.notice.show = '播放内核加载失败，请稍后重试'
                video.dispatchEvent(new CustomEvent('hls-fatal-error', { detail: { type: 'networkError' } }))
              }
            }
          })()
        },
      },
    })

    playerRef.current = art
    setActiveArt(art)

    const syncFullscreenMiniProgressBar = () => {
      const isFullscreenActive = art.fullscreen || art.fullscreenWeb
      const shouldHideMiniProgress =
        playbackRef.current.isFullscreenProgressHidden && isFullscreenActive
      art.template.$player.classList.toggle('oki-hide-mini-progress', shouldHideMiniProgress)
    }

    const syncMobileControlBar = () => {
      const isFullscreenActive = art.fullscreen || art.fullscreenWeb
      const isMobileNow = isTouchDevice()

      const fullscreenControl = art.controls['fullscreen'] as HTMLElement | undefined
      const fullscreenWebControl = art.controls['fullscreenWeb'] as HTMLElement | undefined
      const preferredFullscreenControl = isMobileNow
        ? (fullscreenControl ?? fullscreenWebControl)
        : (fullscreenControl ?? fullscreenWebControl)
      const rightControls = Array.from(
        art.template.$controlsRight.querySelectorAll<HTMLElement>('.art-control'),
      )

      if (isMobileNow && !isFullscreenActive) {
        rightControls.forEach(control => {
          control.style.display = control === preferredFullscreenControl ? '' : 'none'
        })
      } else {
        rightControls.forEach(control => {
          control.style.display = ''
        })
      }
      if (preferredFullscreenControl) {
        preferredFullscreenControl.style.display = ''
      }

      syncFullscreenMiniProgressBar()
    }

    const handleControlViewportChange = _.throttle(() => {
      syncMobileControlBar()
    }, 120)

    art.on('fullscreen', syncMobileControlBar)
    art.on('fullscreenWeb', syncMobileControlBar)
    window.addEventListener('resize', handleControlViewportChange, { passive: true })
    window.addEventListener('orientationchange', handleControlViewportChange)

    art.on('ready', () => {
      if (playerRef.current !== art) return
      syncMobileControlBar()

      if (art.video) {
        // 单一键盘停靠点是外层 #player 容器（TV 导航也以它为锚点）；video 不再单独可 Tab。
        art.video.style.objectFit = 'contain'
        art.video.style.objectPosition = 'center center'
        art.video.style.background = '#000'
      }

      let existingHistory: ViewingHistoryItem | undefined
      const matchesEpisode = (item: ViewingHistoryItem) =>
        historyEpisodeName && item.episodeName
          ? sameEpisodeLabel(item.episodeName, episodes[selectedEpisode])
          : item.episodeIndex === selectedEpisode

      if (canUseTmdbHistory && tmdbMediaType) {
        existingHistory = viewingHistoryRef.current.find(
          item =>
            matchesEpisode(item) &&
            matchesTmdbHistory(item, tmdbMediaType, parsedTmdbId, tmdbSeasonNumberForHistory),
        )

        if (!existingHistory) {
          existingHistory = viewingHistoryRef.current.find(
            item =>
              item.recordType === 'cms' &&
              item.sourceCode === resolvedSourceCode &&
              item.vodId === resolvedVodId &&
              matchesEpisode(item),
          )
        }
      } else {
        existingHistory = viewingHistoryRef.current.find(
          item =>
            item.sourceCode === resolvedSourceCode &&
            item.vodId === resolvedVodId &&
            matchesEpisode(item),
        )
      }

      if (pendingSeekRef.current !== null) {
        if (pendingSeekRef.current > 0) {
          art.seek = pendingSeekRef.current
          showPlayerNotice('已恢复播放进度')
        }
        pendingSeekRef.current = null
      } else if (existingHistory && existingHistory.playbackPosition > 0 &&
        (!existingHistory.episodeName || sameEpisodeLabel(existingHistory.episodeName, episodes[selectedEpisode]))) {
        art.seek = existingHistory.playbackPosition
        showPlayerNotice('已自动跳转到上次观看位置')
      }
      if (pendingPlayRef.current) {
        pendingPlayRef.current = false
        void art.play().catch(() => showPlayerNotice('请点击播放继续观看'))
      }
    })

    const addHistorySnapshot = () => {
      if (!resolvedSourceCode || !resolvedVodId || !detail.videoInfo) return
      const historyImageUrl =
        (canUseTmdbHistory
          ? getBackdropUrl(tmdbPlayback.tmdbDetail?.backdropPath || null, 'w1280')
          : '') ||
        detail.videoInfo.cover ||
        ''
      addViewingHistory({
        recordType: canUseTmdbHistory ? 'tmdb' : 'cms',
        title: detail.videoInfo.title || '未知视频',
        imageUrl: historyImageUrl,
        sourceCode: resolvedSourceCode,
        sourceName: detail.videoInfo.source_name || '',
        vodId: resolvedVodId,
        tmdbMediaType: canUseTmdbHistory ? tmdbMediaType || undefined : undefined,
        tmdbId: canUseTmdbHistory ? parsedTmdbId : undefined,
        tmdbSeasonNumber:
          canUseTmdbHistory && tmdbMediaType === 'tv' ? tmdbSeasonNumberForHistory : undefined,
        episodeIndex: selectedEpisode,
        episodeName: episodes[selectedEpisode],
        playbackPosition: art.currentTime || 0,
        duration: art.duration || 0,
        timestamp: Date.now(),
      })
    }

    art.on('video:play', addHistorySnapshot)
    art.on('video:pause', addHistorySnapshot)
    art.on('video:ended', () => {
      addHistorySnapshot()
      nextEpisode()
    })
    art.on('video:error', addHistorySnapshot)

    let lastTimeUpdate = 0
    const TIME_UPDATE_INTERVAL = 3000

    const timeUpdateHandler = () => {
      if (!resolvedSourceCode || !resolvedVodId || !detail.videoInfo) return
      const currentTime = art.currentTime || 0
      const duration = art.duration || 0
      const timeSinceLastUpdate = Date.now() - lastTimeUpdate

      if (timeSinceLastUpdate >= TIME_UPDATE_INTERVAL && currentTime > 0 && duration > 0) {
        lastTimeUpdate = Date.now()
        const historyImageUrl =
          (canUseTmdbHistory
            ? getBackdropUrl(tmdbPlayback.tmdbDetail?.backdropPath || null, 'w1280')
            : '') ||
          detail.videoInfo.cover ||
          ''
        addViewingHistory({
          recordType: canUseTmdbHistory ? 'tmdb' : 'cms',
          title: detail.videoInfo.title || '未知视频',
          imageUrl: historyImageUrl,
          sourceCode: resolvedSourceCode,
          sourceName: detail.videoInfo.source_name || '',
          vodId: resolvedVodId,
          tmdbMediaType: canUseTmdbHistory ? tmdbMediaType || undefined : undefined,
          tmdbId: canUseTmdbHistory ? parsedTmdbId : undefined,
          tmdbSeasonNumber:
            canUseTmdbHistory && tmdbMediaType === 'tv' ? tmdbSeasonNumberForHistory : undefined,
          episodeIndex: selectedEpisode,
          episodeName: episodes[selectedEpisode],
          playbackPosition: currentTime,
          duration,
          timestamp: Date.now(),
        })
      }
    }

    const throttledTimeUpdate = _.throttle(timeUpdateHandler, TIME_UPDATE_INTERVAL)
    art.on('video:timeupdate', throttledTimeUpdate)

    // 手动实现 autoMini：Artplayer 内置 autoMini 监听 window.scroll，
    // 但应用使用 Radix ScrollArea 管理滚动，window.scroll 永远不触发。
    // 这里监听 ScrollArea viewport 的 scroll 事件，手动切换 art.mini。
    let miniCleanup: (() => void) | undefined
    if (playbackRef.current.isAutoMiniEnabled && containerRef.current) {
      const scrollViewport = document.querySelector(
        '[data-main-scroll-area] [data-slot="scroll-area-viewport"]',
      ) as HTMLElement | null
      const playerSection = containerRef.current.closest('section')

      if (scrollViewport && playerSection) {
        let isMini = false
        const VISIBILITY_GAP = 50
        const applyMiniPosition = () => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const miniEl = (playerRef.current as any)?.template?.$mini as HTMLElement | undefined
          if (!miniEl) return

          const isMobile = window.matchMedia('(max-width: 639px)').matches
          const isTablet = window.matchMedia('(min-width: 640px) and (max-width: 1023px)').matches
          const currentRect = miniEl.getBoundingClientRect()
          const rect = computeMiniPlayerRect({
            viewportWidth: window.innerWidth,
            viewportHeight: window.innerHeight,
            currentWidth: currentRect.width,
            currentHeight: currentRect.height,
            isMobile,
            isTablet,
          })

          miniEl.style.width = `${rect.width}px`
          miniEl.style.height = `${rect.height}px`
          miniEl.style.top = `${rect.top}px`
          miniEl.style.left = `${rect.left}px`
        }
        const handleViewportChange = _.throttle(() => {
          if (!isMini) return
          requestAnimationFrame(applyMiniPosition)
        }, 120)

        const checkVisibility = _.throttle(() => {
          if (!playerRef.current) return

          const scrollRect = scrollViewport.getBoundingClientRect()
          const sectionRect = playerSection.getBoundingClientRect()

          // section 底部在滚动区域顶部以下且 section 顶部在滚动区域底部以上，则可见
          const isVisible =
            sectionRect.bottom > scrollRect.top + VISIBILITY_GAP &&
            sectionRect.top < scrollRect.bottom - VISIBILITY_GAP

          if (!isVisible && !isMini) {
            // 进入迷你模式前固定 section 高度，防止 fixed 定位导致布局塌陷
            playerSection.style.minHeight = `${sectionRect.height}px`
            isMini = true
            playerRef.current.mini = true
            requestAnimationFrame(applyMiniPosition)
          } else if (isVisible && isMini) {
            isMini = false
            playerRef.current.mini = false
            playerSection.style.minHeight = ''
          }
        }, 200)

        scrollViewport.addEventListener('scroll', checkVisibility, { passive: true })
        window.addEventListener('resize', handleViewportChange, { passive: true })
        window.addEventListener('orientationchange', handleViewportChange)

        miniCleanup = () => {
          checkVisibility.cancel()
          handleViewportChange.cancel()
          scrollViewport.removeEventListener('scroll', checkVisibility)
          window.removeEventListener('resize', handleViewportChange)
          window.removeEventListener('orientationchange', handleViewportChange)
          if (playerRef.current) {
            playerRef.current.mini = false
          }
          playerSection.style.minHeight = ''
        }
      }
    }

    return () => {
      miniCleanup?.()
      throttledTimeUpdate.cancel()
      handleControlViewportChange.cancel()
      window.removeEventListener('resize', handleControlViewportChange)
      window.removeEventListener('orientationchange', handleControlViewportChange)
      art.off('fullscreen', syncMobileControlBar)
      art.off('fullscreenWeb', syncMobileControlBar)
      if (playerRef.current && playerRef.current.destroy) {
        addHistorySnapshot()
        setActiveArt(current => (current === art ? null : current))
        playerRef.current.destroy(false)
        playerRef.current = null
      }
    }
  }, [
    addViewingHistory,
    adFilteringEnabled,
    buildCurrentPlayPath,
    canUseTmdbHistory,
    detail,
    episodes,
    historyEpisodeName,
    navigate,
    playbackState,
    parsedTmdbId,
    resolvedSourceCode,
    resolvedVodId,
    retryVersion,
    selectedEpisode,
    showPlayerNotice,
    tmdbPlayback.tmdbDetail?.backdropPath,
    tmdbMediaType,
    tmdbSeasonNumberForHistory,
  ])

  const handleEpisodeChange = (displayIndex: number) => {
    const actualIndex = episodePagination.toActualIndex(displayIndex)
    if (actualIndex === selectedEpisode) return
    recovery.cancel()
    pendingSeekRef.current = null
    pendingPlayRef.current = false
    navigate(buildCurrentPlayPath(actualIndex), { replace: true, state: playbackState })
  }

  const changeSource = (target: PlaybackTarget, position: number, play: boolean, manualSeason?: number) => {
    preparedSwitch.current = {
      key: buildDetailRequestKey(target.sourceCode, target.vodId),
      result: target.detail,
      position,
      play,
    }
    navigate(buildCurrentPlayPath(target.index, {
      sourceCode: target.sourceCode,
      vodId: target.vodId,
      seasonNumber: manualSeason,
    }), { replace: true, state: playbackState })
  }
  const movie = tmdbMediaType === 'movie' || playbackState?.cmsMovie === true
  const sourceSwitch = useSourceSwitch({
    routeKey: location.key,
    current: detail,
    selected: selectedEpisode,
    season: tmdbSeasonNumberForHistory,
    movie,
    client: cmsClient,
    sources: videoAPIs,
    onError: message => toast.error(message),
    onSwitch: ({ option, detail: target }, index, resume) => {
      changeSource(
        { detail: target, sourceCode: option.sourceCode, vodId: option.bestVodId, index },
        resume ? playerRef.current?.currentTime || 0 : 0,
        Boolean(playerRef.current?.playing),
        !resume && tmdbMediaType === 'tv' ? detailSeason(target, index) : undefined,
      )
      showPlayerNotice(`已切换到 ${option.sourceName}`)
    },
  })

  const handleSourceChange = (sourceCode: string) => {
    const option = sourceOptions.find(item => item.sourceCode === sourceCode)
    if (!option?.bestVodId || (sourceCode === resolvedSourceCode && option.bestVodId === resolvedVodId)) return
    recovery.cancel()
    void sourceSwitch.check(option)
  }

  const handleSeasonChange = (seasonNumber: number) => {
    if (!isTmdbRoute || tmdbMediaType !== 'tv') return

    recovery.cancel()
    pendingSeekRef.current = null

    const seasonSourceOptions = tmdbPlayback.getSourceOptionsForSeason(seasonNumber)
    if (seasonSourceOptions.length === 0) {
      showPlayerNotice('该季暂无可用源')
      return
    }

    const preferredSource =
      seasonSourceOptions.find(option => option.sourceCode === resolvedSourceCode) || seasonSourceOptions[0]

    const nextPath = buildTmdbPlayPath('tv', parsedTmdbId, {
      sourceCode: preferredSource.sourceCode,
      vodId: preferredSource.bestVodId,
      episodeIndex: 0,
      seasonNumber,
    })

    navigate(nextPath, { replace: true })
  }

  const handleToggleCmsFavorite = useCallback(() => {
    if (!isCmsRoute || !resolvedVodId || !resolvedSourceCode) return

    const video: VideoItem = {
      vod_id: resolvedVodId,
      vod_name: detail?.videoInfo?.title || '未知视频',
      vod_pic: detail?.videoInfo?.cover,
      vod_year: detail?.videoInfo?.year,
      vod_area: detail?.videoInfo?.area,
      vod_remarks: detail?.videoInfo?.remarks,
      vod_content: detail?.videoInfo?.desc,
      type_name: detail?.videoInfo?.type,
      source_code: resolvedSourceCode,
      source_name: detail?.videoInfo?.source_name || '',
    }

    toggleCmsFavorite(video)
    toast.success(cmsFavoriteActive ? '已取消收藏' : '已加入收藏')
  }, [
    cmsFavoriteActive,
    detail?.videoInfo?.area,
    detail?.videoInfo?.cover,
    detail?.videoInfo?.desc,
    detail?.videoInfo?.remarks,
    detail?.videoInfo?.source_name,
    detail?.videoInfo?.title,
    detail?.videoInfo?.type,
    detail?.videoInfo?.year,
    isCmsRoute,
    resolvedSourceCode,
    resolvedVodId,
    toggleCmsFavorite,
  ])

  const handleToggleTmdbFavorite = useCallback(() => {
    if (!isTmdbRoute || !tmdbMediaType || parsedTmdbId <= 0) return

    const tmdbMedia: TmdbMediaItem = {
      id: parsedTmdbId,
      mediaType: tmdbMediaType,
      title: tmdbPlayback.tmdbDetail?.title || '未知视频',
      originalTitle: tmdbPlayback.tmdbDetail?.originalTitle || tmdbPlayback.tmdbDetail?.title || '未知视频',
      overview: tmdbPlayback.tmdbDetail?.overview || '',
      posterPath: tmdbPlayback.tmdbDetail?.posterPath || null,
      backdropPath: tmdbPlayback.tmdbDetail?.backdropPath || null,
      logoPath: tmdbPlayback.tmdbDetail?.logoPath || null,
      releaseDate: tmdbPlayback.tmdbDetail?.releaseDate || '',
      voteAverage: tmdbPlayback.tmdbDetail?.voteAverage || 0,
      voteCount: tmdbPlayback.tmdbDetail?.voteCount || 0,
      popularity: tmdbPlayback.tmdbDetail?.popularity || 0,
      genreIds: tmdbPlayback.tmdbDetail?.genreIds || [],
      originalLanguage: tmdbPlayback.tmdbDetail?.originalLanguage || '',
      originCountry: tmdbPlayback.tmdbDetail?.originCountry || [],
    }

    toggleTmdbFavorite(tmdbMedia)
    toast.success(tmdbFavoriteActive ? '已取消收藏' : '已加入收藏')
  }, [
    isTmdbRoute,
    parsedTmdbId,
    tmdbFavoriteActive,
    tmdbMediaType,
    tmdbPlayback.tmdbDetail?.backdropPath,
    tmdbPlayback.tmdbDetail?.genreIds,
    tmdbPlayback.tmdbDetail?.logoPath,
    tmdbPlayback.tmdbDetail?.originalLanguage,
    tmdbPlayback.tmdbDetail?.originalTitle,
    tmdbPlayback.tmdbDetail?.originCountry,
    tmdbPlayback.tmdbDetail?.overview,
    tmdbPlayback.tmdbDetail?.popularity,
    tmdbPlayback.tmdbDetail?.posterPath,
    tmdbPlayback.tmdbDetail?.releaseDate,
    tmdbPlayback.tmdbDetail?.title,
    tmdbPlayback.tmdbDetail?.voteAverage,
    tmdbPlayback.tmdbDetail?.voteCount,
    toggleTmdbFavorite,
  ])

  const sourceOptions = useMemo(() => {
    if (isTmdbRoute) {
      return tmdbPlayback.sourceOptions
    }
    if (cmsOptions.length) return cmsOptions

    const sourceName =
      detail?.videoInfo?.source_name || sourceConfig?.name || routeSourceCode || resolvedSourceCode || '直连源'

    return [
      {
        sourceCode: resolvedSourceCode,
        sourceName,
        bestVodId: resolvedVodId,
        bestScore: 0,
        seasonHints: [],
      },
    ]
  }, [
    cmsOptions,
    detail?.videoInfo?.source_name,
    isTmdbRoute,
    resolvedSourceCode,
    resolvedVodId,
    routeSourceCode,
    sourceConfig?.name,
    tmdbPlayback.sourceOptions,
  ])

  const recovery = usePlaybackRecovery({
    art: activeArt,
    current: detail ? { detail, sourceCode: resolvedSourceCode, vodId: resolvedVodId, index: selectedEpisode } : null,
    options: sourceOptions,
    sources: videoAPIs,
    client: cmsClient,
    movie,
    season: tmdbSeasonNumberForHistory,
    automatic: playback.isAutoSourceSwitchEnabled === true,
    retry(position) {
      pendingSeekRef.current = position
      pendingPlayRef.current = true
      setRetryVersion(value => value + 1)
    },
    switchTo: (target, position) => changeSource(target, position, true),
  })

  useEffect(() => {
    setDismissedBetterNoticeKeys([])
  }, [isTmdbRoute, parsedTmdbId, querySeasonNumber, tmdbMediaType])

  const currentSourceOption = useMemo(() => {
    if (!isTmdbRoute || !resolvedSourceCode) return null
    return sourceOptions.find(option => option.sourceCode === resolvedSourceCode) || null
  }, [isTmdbRoute, resolvedSourceCode, sourceOptions])

  const bestSourceOption = useMemo(() => {
    if (!isTmdbRoute || sourceOptions.length === 0) return null
    return sourceOptions.reduce((best, option) => (option.bestScore > best.bestScore ? option : best), sourceOptions[0])
  }, [isTmdbRoute, sourceOptions])

  const betterSourceNoticeKey = useMemo(() => {
    if (!isTmdbRoute || !bestSourceOption) return ''

    const currentScore = currentSourceOption?.bestScore ?? -1
    const hasDifferentTarget =
      bestSourceOption.sourceCode !== resolvedSourceCode || bestSourceOption.bestVodId !== resolvedVodId
    if (!hasDifferentTarget || bestSourceOption.bestScore <= currentScore) return ''

    const seasonScope =
      tmdbMediaType === 'tv' ? (tmdbPlayback.selectedSeasonNumber ?? querySeasonNumber ?? 0) : 0

    return [
      tmdbMediaType || 'movie',
      parsedTmdbId,
      seasonScope,
      `${resolvedSourceCode}:${resolvedVodId}`,
      `${bestSourceOption.sourceCode}:${bestSourceOption.bestVodId}:${bestSourceOption.bestScore}`,
    ].join('|')
  }, [
    currentSourceOption?.bestScore,
    isTmdbRoute,
    bestSourceOption,
    parsedTmdbId,
    querySeasonNumber,
    resolvedSourceCode,
    resolvedVodId,
    tmdbMediaType,
    tmdbPlayback.selectedSeasonNumber,
  ])

  const shouldShowBetterSourceNotice =
    Boolean(betterSourceNoticeKey) && !dismissedBetterNoticeKeys.includes(betterSourceNoticeKey)

  const clearBetterNoticeRuntime = useCallback(() => {
    if (betterNoticeTimerRef.current) {
      window.clearTimeout(betterNoticeTimerRef.current)
      betterNoticeTimerRef.current = null
    }
    if (betterNoticeAnimationFrameRef.current) {
      window.cancelAnimationFrame(betterNoticeAnimationFrameRef.current)
      betterNoticeAnimationFrameRef.current = null
    }
  }, [])

  const dismissBetterSourceNotice = useCallback(() => {
    if (!betterSourceNoticeKey) return
    setDismissedBetterNoticeKeys(prev =>
      prev.includes(betterSourceNoticeKey) ? prev : [...prev.slice(-29), betterSourceNoticeKey],
    )
  }, [betterSourceNoticeKey])

  useEffect(() => {
    clearBetterNoticeRuntime()

    if (!shouldShowBetterSourceNotice || !betterSourceNoticeKey) {
      setBetterNoticeProgress(100)
      return
    }

    setBetterNoticeProgress(100)

    betterNoticeAnimationFrameRef.current = window.requestAnimationFrame(() => {
      betterNoticeAnimationFrameRef.current = window.requestAnimationFrame(() => {
        setBetterNoticeProgress(0)
        betterNoticeAnimationFrameRef.current = null
      })
    })

    betterNoticeTimerRef.current = window.setTimeout(() => {
      dismissBetterSourceNotice()
    }, BETTER_SOURCE_NOTICE_DURATION)

    return () => {
      clearBetterNoticeRuntime()
    }
  }, [betterSourceNoticeKey, clearBetterNoticeRuntime, dismissBetterSourceNotice, shouldShowBetterSourceNotice])

  const handleSwitchToBetterSource = () => {
    if (!bestSourceOption) return
    if (betterSourceNoticeKey) {
      setDismissedBetterNoticeKeys(prev =>
        prev.includes(betterSourceNoticeKey) ? prev : [...prev.slice(-29), betterSourceNoticeKey],
      )
    }
    handleSourceChange(bestSourceOption.sourceCode)
  }

  const shouldShowMatchingNotice = Boolean(
    isTmdbRoute && tmdbPlayback.playlist.loading && tmdbPlayback.playlist.searched,
  )

  const matchingNoticeText = useMemo(() => {
    const { completed, total, currentSourceName, lastResultSourceName } = tmdbPlayback.playlist.progress
    const progressText = total > 0 ? `${Math.min(completed, total)}/${total}` : '--/--'
    const sourceText = currentSourceName || lastResultSourceName
    return sourceText ? `持续匹配中 ${progressText} · ${sourceText}` : `持续匹配中 ${progressText}`
  }, [tmdbPlayback.playlist.progress])

  const loadingProgressText = isTmdbRoute
    ? tmdbPlayback.playlist.loading
      ? matchingNoticeText
      : tmdbPlayback.tmdbLoading
        ? '正在加载影视详情...'
        : undefined
    : undefined

  const shouldShowOverlayNotices =
    shouldShowMatchingNotice || shouldShowBetterSourceNotice || transientNotices.length > 0

  const title = detail?.videoInfo?.title || tmdbPlayback.tmdbDetail?.title || '未知视频'
  const sourceName =
    detail?.videoInfo?.source_name ||
    sourceOptions.find(option => option.sourceCode === resolvedSourceCode)?.sourceName ||
    '未知来源'

  const rawOverview = tmdbPlayback.tmdbDetail?.overview || detail?.videoInfo?.desc || ''
  const overview = isCmsRoute ? stripHtmlTags(rawOverview) : rawOverview
  const pageTitle = title || '视频播放'
  useDocumentTitle(pageTitle)

  const recommendationItems = isTmdbRoute
    ? tmdbPlayback.recommendations.length > 0
      ? tmdbPlayback.recommendations
      : fallbackRecommendations
    : []
  const detailLink =
    isTmdbRoute && tmdbMediaType ? buildTmdbDetailPath(tmdbMediaType, parsedTmdbId) : undefined
  const seasonCount =
    tmdbMediaType === 'tv'
      ? tmdbPlayback.tmdbRichDetail?.number_of_seasons || tmdbPlayback.seasonOptions.length
      : undefined
  const episodeCount =
    tmdbMediaType === 'tv'
      ? tmdbPlayback.tmdbRichDetail?.number_of_episodes || detail?.episodes.length
      : undefined
  const hasSeasonPanel = !isCmsRoute && tmdbPlayback.seasonOptions.length > 0

  const modeLabel = isTmdbRoute ? 'TMDB 播放模式' : 'CMS 直连模式'
  const collapsibleContentClassName =
    'overflow-hidden border-t border-border/45 p-3 md:p-4 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:slide-in-from-top-1 data-[state=closed]:slide-out-to-top-1 data-[state=open]:duration-300 data-[state=closed]:duration-200'

  const getPanelClassName = (panel: 'source' | 'season' | 'episode') =>
    cn(
      'overflow-hidden rounded-lg border border-border/60 bg-card/55 transition-all',
      activeRightPanel === panel && 'xl:flex xl:min-h-0 xl:flex-1 xl:flex-col',
    )

  useEffect(() => {
    if (isCmsRoute && !hasCmsChoices && activeRightPanel !== 'episode') {
      setActiveRightPanel('episode')
      return
    }

    if (!hasSeasonPanel && activeRightPanel === 'season') {
      setActiveRightPanel('episode')
    }
  }, [activeRightPanel, hasCmsChoices, hasSeasonPanel, isCmsRoute])

  const { shouldShowLoading, primaryError } = derivePlayerViewState({
    hasDetail: Boolean(detail),
    loading,
    error,
    routeError,
    isTmdbRoute,
    tmdbLoading: tmdbPlayback.tmdbLoading,
    tmdbPlaylistLoading: tmdbPlayback.playlist.loading,
    tmdbError: tmdbPlayback.tmdbError,
    tmdbPlaylistSearched: tmdbPlayback.playlist.searched,
  })
  const loadingMode = isCmsRoute ? 'cms' : 'tmdb'
  const renderErrorState = (message: string) => {
    const isNoMatch = message.includes('没有匹配到可播放资源')
    const isRouteInvalid = message.includes('无效的播放地址')
    const isSourceConfigIssue = message.includes('未找到对应视频源配置')
    const needsRelink = resolvedSourceCode.startsWith('sub:')

    const title = isRouteInvalid
      ? '这个播放地址不可用'
      : isNoMatch
        ? '找不到匹配播放源'
        : '视频暂时无法播放'
    const primaryAction = (window.history.state?.idx ?? 0) > 0
      ? { label: '返回上一页', onClick: () => navigate(-1) }
      : { label: '返回首页', to: '/' }

    const secondaryAction = isNoMatch
      ? detailLink
        ? {
            label: '返回详情页重试',
            to: detailLink,
            variant: 'outline' as const,
          }
        : {
            label: '视频源设置',
            to: '/settings/source',
            variant: 'outline' as const,
          }
      : isSourceConfigIssue
        ? {
            label: needsRelink ? '重新关联视频源' : '视频源设置',
            to: needsRelink ? '/settings/source#source-links' : '/settings/source',
            variant: 'outline' as const,
          }
        : detailLink
          ? {
              label: '查看影视详情',
              to: detailLink,
              variant: 'outline' as const,
            }
          : undefined

    return (
      <PlayerErrorState
        title={title}
        description={message}
        primaryAction={primaryAction}
        secondaryAction={secondaryAction}
      />
    )
  }

  if (isTmdbRoute && !tmdbEnabled) {
    return (
      <PlayerErrorState
        title="TMDB 模式未启用"
        description="当前未开启 TMDB 智能模式，无法使用 TMDB 播放功能。请在设置中开启或返回首页。"
        primaryAction={{
          label: '返回首页',
          onClick: () => navigate('/'),
        }}
        secondaryAction={{
          label: '前往设置',
          to: '/settings/system',
          variant: 'outline' as const,
        }}
      />
    )
  }

  if (shouldShowLoading || (!detail && !primaryError && resolvedSourceCode && resolvedVodId)) {
    return <PlayerLoadingSkeleton mode={loadingMode} progressText={loadingProgressText} />
  }

  if (primaryError) {
    if (tmdbPlayback.tmdbError && !routeError) {
      return <TmdbDetailFailure error={tmdbPlayback.tmdbError} retry={tmdbPlayback.retryDetail} />
    }
    if (isTmdbRoute && !resolvedSourceCode && tmdbPlayback.playlist.error === NO_SOURCE_ERROR) {
      return <VideoSourceEmpty />
    }
    return renderErrorState(primaryError)
  }

  if (!detail || detail.episodes.length === 0) {
    return renderErrorState(error || '无法获取播放信息')
  }

  if (selectedEpisode < 0) {
    return (
      <SourceEpisodeDialog
        detail={detail}
        reason="当前视频源中无法确认上次观看的剧集"
        onSelect={index => {
          pendingSeekRef.current = 0
          navigate(buildCurrentPlayPath(index), { replace: true, state: playbackState })
        }}
        onCancel={() => navigate(-1)}
      />
    )
  }

  const showRecovery = !sourceSwitch.checking && (
    recovery.phase === 'failed' || recovery.phase === 'unavailable' || recovery.phase === 'checking'
  )

  return (
    <div className="space-y-2">
      {sourceSwitch.choice && (
        <SourceEpisodeDialog
          detail={sourceSwitch.choice.detail}
          reason={sourceSwitch.choice.reason}
          onSelect={sourceSwitch.choose}
          onCancel={sourceSwitch.dismiss}
        />
      )}
      {isTmdbRoute && (
        <PlayerHeroSection
          modeLabel={modeLabel}
          sourceName={sourceName}
          title={title}
          overview={overview}
          posterPath={tmdbPlayback.tmdbDetail?.posterPath}
          backdropPath={tmdbPlayback.tmdbDetail?.backdropPath}
          tmdbMediaType={tmdbMediaType}
          currentEpisodeText={episodes[selectedEpisode] || `第 ${selectedEpisode + 1} 集`}
          totalEpisodeText={`${detail.episodes.length} 集`}
          onBack={() => navigate(-1)}
        />
      )}

      <section className="grid items-start gap-2 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-3">
          <section data-recovery={showRecovery || undefined} className="group relative overflow-hidden rounded-lg border border-border/60 bg-black/95 shadow-lg data-[recovery=true]:[&_.art-loading]:hidden! data-[recovery=true]:[&_.art-bottom]:hidden!">
            <div
              id="player"
              data-tv-player=""
              tabIndex={0}
              role="region"
              aria-label="视频播放器"
              aria-keyshortcuts="Enter Space"
              onKeyDown={handlePlayerKeyDown}
              ref={containerRef}
              className="aspect-video min-h-[180px] w-full bg-black outline-none sm:h-[clamp(240px,56vw,74vh)] sm:min-h-[220px] sm:aspect-auto [&_.art-video-player]:!h-full [&_.art-video-player]:!w-full [&_.artplayer-app]:!h-full [&_.artplayer-app]:!w-full [&_video]:!h-full [&_video]:!w-full"
            />
            {/* 焦点环由覆盖层绘制：Artplayer 子层会盖住容器自身的 inset ring */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-[70] rounded-lg ring-2 ring-inset ring-ring opacity-0 group-has-[#player:focus-visible]:opacity-100"
            />
            {seekPreviewOverlay &&
              (playerOverlayContainer
                ? createPortal(seekPreviewOverlay, playerOverlayContainer)
                : seekPreviewOverlay)}
            {volumeOverlay &&
              (playerOverlayContainer ? createPortal(volumeOverlay, playerOverlayContainer) : volumeOverlay)}
            {!showRecovery && shouldShowOverlayNotices && (
              <div className="pointer-events-none absolute top-3 right-3 z-30 flex max-w-[min(92vw,420px)] flex-col items-end gap-2">
                {shouldShowMatchingNotice && (
                  <div className="pointer-events-auto w-[min(86vw,320px)] overflow-hidden rounded-md border border-amber-300/35 bg-black/68 shadow-lg backdrop-blur-sm">
                    <div className="flex items-center gap-2 px-3 py-2 text-xs text-white">
                      <span className="inline-flex size-3.5 animate-spin rounded-full border border-amber-200 border-t-transparent" />
                      <span className="truncate">{matchingNoticeText}</span>
                    </div>
                  </div>
                )}

                {shouldShowBetterSourceNotice && bestSourceOption && (
                  <div className="pointer-events-auto w-[min(90vw,360px)] overflow-hidden rounded-md border border-emerald-300/35 bg-black/72 shadow-lg backdrop-blur-sm">
                    <div className="flex items-center justify-between gap-2 px-3 py-2 text-xs text-white">
                      <div className="min-w-0">
                        <p className="truncate text-[12px] font-semibold">匹配到更优结果</p>
                        <p className="mt-0.5 truncate text-[11px] text-white/80">
                          {bestSourceOption.sourceName}（{bestSourceOption.bestScore} 分）
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="secondary"
                          className="h-7 rounded-full px-3 text-[11px]"
                          onClick={handleSwitchToBetterSource}
                        >
                          切换
                        </Button>
                        <button
                          type="button"
                          className="-my-2 inline-flex min-h-11 min-w-6 items-center justify-center rounded-full p-1.5 text-white/70 transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none motion-reduce:transition-none sm:my-0 sm:min-h-6"
                          aria-label="关闭更优匹配提示"
                          onClick={dismissBetterSourceNotice}
                        >
                          <X className="size-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="h-0.5 border-t border-white/12 bg-white/20">
                      <div
                        className="h-full bg-emerald-400 transition-[width] ease-linear"
                        style={{
                          width: `${betterNoticeProgress}%`,
                          transitionDuration: `${BETTER_SOURCE_NOTICE_DURATION}ms`,
                        }}
                      />
                    </div>
                  </div>
                )}

                {transientNotices.map(notice => (
                  <div
                    key={notice.id}
                    className="pointer-events-auto w-[min(78vw,340px)] overflow-hidden rounded-md border border-white/15 bg-black/65 shadow-lg backdrop-blur-sm"
                  >
                    <div className="px-3 py-1.5 text-xs text-white">{notice.message}</div>
                    <div className="h-0.5 bg-white/20">
                      <div
                        className="h-full bg-red-500 transition-[width] ease-linear"
                        style={{
                          width: `${notice.progress}%`,
                          transitionDuration: `${notice.duration}ms`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
            {showRecovery && (
              <div className="absolute inset-0 z-[130] overflow-y-auto bg-black text-white">
                <div className="mx-auto flex h-full max-h-72 min-h-fit max-w-md flex-col items-center justify-center gap-3 px-4 py-3 text-center">
                  <div role="status" className="space-y-1">
                    <p className="text-sm font-semibold sm:text-base">
                      {recovery.phase === 'checking' ? '正在确认备用源的剧集'
                        : recovery.phase === 'unavailable' ? '未能确认同集，请手动换源' : '当前线路加载失败'}
                    </p>
                    {recovery.help && <p className="text-xs leading-5 text-white/80 sm:text-sm">{recovery.help}</p>}
                  </div>
                  <div className="flex flex-wrap justify-center gap-2 max-sm:[&>button]:min-h-11">
                    {recovery.phase === 'checking' ? (
                      <Button size="sm" variant="secondary" onClick={recovery.cancel}>取消</Button>
                    ) : (
                      <>
                        <Button size="sm" className="bg-white text-black hover:bg-white/90 focus-visible:ring-white" onClick={recovery.retry}>重试当前线路</Button>
                        {recovery.switchSource && (
                          <Button size="sm" variant="secondary" onClick={recovery.switchSource}>换源续播</Button>
                        )}
                        {recovery.undo && (
                          <Button size="sm" variant="secondary" onClick={recovery.undo}>撤回换源</Button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>
            )}
            {sourceSwitch.checking && (
              <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/50 backdrop-blur-[2px]">
                <div className="flex items-center gap-2 rounded-full bg-black/55 px-3 py-1.5 text-sm text-white">
                  <Spinner size="sm" />
                  正在切换资源...
                </div>
              </div>
            )}
          </section>
          <div className="flex flex-wrap items-center gap-2">
            <EpisodeProbe
              current={detail}
              currentSourceCode={resolvedSourceCode}
              currentVodId={resolvedVodId}
              options={sourceOptions}
              selected={selectedEpisode}
              season={tmdbSeasonNumberForHistory}
              movie={movie}
            />
            <EpisodeSkip
              art={activeArt}
              ruleKey={isTmdbRoute
                ? currentTmdbSelectionScopeKey
                : JSON.stringify(['cms', sourceConfig?.id, resolvedVodId])}
              episodeIndex={selectedEpisode}
              autoNext={playback.isAutoPlayEnabled}
            />
            {recovery.phase && !showRecovery && !sourceSwitch.checking && (
              <div role="status" className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-muted-foreground">
                  {recovery.phase === 'retrying' ? '播放中断，正在重试当前线路'
                    : recovery.phase === 'switched' ? '已切换到同集备用源' : '已回到原线路'}
                </span>
                {recovery.undo && (
                  <Button size="sm" variant="outline" onClick={recovery.undo}>撤回换源</Button>
                )}
              </div>
            )}
          </div>
        </div>

        <aside className="min-w-0 xl:sticky xl:top-20 xl:h-[clamp(240px,56vw,74vh)] xl:min-h-[220px] xl:pr-1">
          {isCmsRoute && !hasCmsChoices ? (
            <section className="space-y-3 rounded-lg border border-border/60 bg-card/55 p-3 md:p-4 xl:h-full xl:min-h-0">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">选集</h2>
                <span className="text-muted-foreground text-xs">共 {detail.episodes.length} 集</span>
              </div>
              <PlayerEpisodePanel
                totalEpisodes={detail.episodes.length}
                selectedEpisode={selectedEpisode}
                isReversed={episodePagination.isReversed}
                onToggleOrder={() => episodePagination.setIsReversed(prev => !prev)}
                pageRanges={episodePagination.pageRanges}
                currentPageRange={episodePagination.currentPageRange}
                onPageRangeChange={episodePagination.setCurrentPageRange}
                episodes={episodePagination.currentPageEpisodes}
                onEpisodeSelect={handleEpisodeChange}
                episodeProgressMap={episodeProgressMap}
                compact
                fillHeight
                hideHeader
                className="border-0 bg-transparent p-0 md:p-0"
              />
            </section>
          ) : (
            <div className="space-y-3 xl:flex xl:h-full xl:flex-col xl:gap-3 xl:space-y-0">
              <Collapsible
                open={activeRightPanel === 'source'}
                onOpenChange={open => setActiveRightPanel(open ? 'source' : null)}
                className={getPanelClassName('source')}
              >
                <CollapsibleTrigger asChild>
                  <button
                    type="button"
                    aria-label="展开或收起换源面板"
                    data-tv-panel="sources"
                    className="flex min-w-0 w-full items-center justify-between gap-2 px-3 py-3 text-sm font-semibold focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none md:px-4"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate">换源</span>
                      <span className="text-muted-foreground truncate text-xs">{sourceOptions.length} 源</span>
                    </span>
                    <ChevronDown
                      className={`size-4 transition-transform ${activeRightPanel === 'source' ? 'rotate-180' : ''}`}
                    />
                  </button>
                </CollapsibleTrigger>
                <CollapsibleContent
                  className={cn(
                    collapsibleContentClassName,
                    activeRightPanel === 'source' && 'xl:flex xl:flex-1 xl:min-h-0 xl:flex-col',
                  )}
                >
                  <ScrollArea className="max-h-44 sm:max-h-56 xl:h-full xl:max-h-none">
                    <div className="grid grid-cols-2 gap-2 pr-2 sm:flex sm:flex-wrap">
                      {sourceOptions.map(option => {
                        const active = option.sourceCode === resolvedSourceCode
                        return (
                          <Button
                            key={option.sourceCode}
                            size="sm"
                            variant={active ? 'default' : 'secondary'}
                            className="min-w-0 max-w-full justify-between rounded-full sm:w-auto sm:max-w-[240px]"
                            aria-current={active ? 'true' : undefined}
                            aria-label={`切换到视频源 ${option.sourceName}`}
                            data-tv-source={option.sourceCode}
                            onClick={() => handleSourceChange(option.sourceCode)}
                          >
                            <span className="truncate">{option.sourceName}</span>
                            {isTmdbRoute && <span className="shrink-0 text-[11px] opacity-70">{option.bestScore}</span>}
                          </Button>
                        )
                      })}
                    </div>
                  </ScrollArea>
                </CollapsibleContent>
              </Collapsible>

            {hasSeasonPanel && (
              <Collapsible
                open={activeRightPanel === 'season'}
                onOpenChange={open => setActiveRightPanel(open ? 'season' : null)}
                className={getPanelClassName('season')}
              >
                <CollapsibleTrigger asChild>
                  <button
                    type="button"
                    aria-label="展开或收起选季面板"
                    className="flex min-w-0 w-full items-center justify-between gap-2 px-3 py-3 text-sm font-semibold focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none md:px-4"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate">选季</span>
                      <span className="text-muted-foreground truncate text-xs">
                        {tmdbPlayback.seasonOptions.length} 季
                      </span>
                    </span>
                    <ChevronDown
                      className={`size-4 transition-transform ${activeRightPanel === 'season' ? 'rotate-180' : ''}`}
                    />
                  </button>
                </CollapsibleTrigger>
                <CollapsibleContent
                  className={cn(
                    collapsibleContentClassName,
                    activeRightPanel === 'season' && 'xl:flex-1 xl:min-h-0',
                  )}
                >
                  <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                    {tmdbPlayback.seasonOptions.map(option => {
                      const active = option.seasonNumber === tmdbPlayback.selectedSeasonNumber
                      return (
                        <Button
                          key={option.seasonNumber}
                          size="sm"
                          variant={active ? 'default' : 'secondary'}
                          className="min-w-0 max-w-full justify-between rounded-full sm:w-auto sm:max-w-[240px]"
                          aria-current={active ? 'true' : undefined}
                          aria-label={`切换到第 ${option.seasonNumber} 季`}
                          onClick={() => handleSeasonChange(option.seasonNumber)}
                        >
                          <span className="truncate">S{option.seasonNumber}</span>
                          <span className="shrink-0 text-[11px] opacity-70">{option.matchedSourceCount}</span>
                        </Button>
                      )
                    })}
                  </div>
                </CollapsibleContent>
              </Collapsible>
            )}
            {episodes.length > 0 && (
                <Collapsible
                  open={activeRightPanel === 'episode'}
                  onOpenChange={open => setActiveRightPanel(open ? 'episode' : null)}
                  className={getPanelClassName('episode')}
                >
                  <CollapsibleTrigger asChild>
                    <button
                      type="button"
                      aria-label="展开或收起选集面板"
                      data-tv-panel="episodes"
                      className="flex min-w-0 w-full items-center justify-between gap-2 px-3 py-3 text-sm font-semibold focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none md:px-4"
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="shrink-0">选集</span>
                        <span className="text-muted-foreground truncate text-xs">
                          {episodes[selectedEpisode]} / 共 {detail.episodes.length} 集
                        </span>
                      </span>
                      <ChevronDown
                        className={`size-4 transition-transform ${activeRightPanel === 'episode' ? 'rotate-180' : ''}`}
                      />
                    </button>
                  </CollapsibleTrigger>
                  <CollapsibleContent
                    className={cn(
                      collapsibleContentClassName,
                      activeRightPanel === 'episode' && 'xl:flex-1 xl:min-h-0',
                    )}
                  >
                    <div className={activeRightPanel === 'episode' ? 'xl:h-full' : undefined}>
                      <PlayerEpisodePanel
                        totalEpisodes={detail.episodes.length}
                        selectedEpisode={selectedEpisode}
                        isReversed={episodePagination.isReversed}
                        onToggleOrder={() => episodePagination.setIsReversed(prev => !prev)}
                        pageRanges={episodePagination.pageRanges}
                        currentPageRange={episodePagination.currentPageRange}
                        onPageRangeChange={episodePagination.setCurrentPageRange}
                        episodes={episodePagination.currentPageEpisodes}
                        onEpisodeSelect={handleEpisodeChange}
                        episodeProgressMap={episodeProgressMap}
                        compact
                        fillHeight={activeRightPanel === 'episode'}
                        hideHeader
                        className="border-0 bg-transparent p-0 md:p-0"
                      />
                    </div>
                  </CollapsibleContent>
                </Collapsible>
            )}
            </div>
          )}
        </aside>
      </section>

      <PlayerInfoAndRecommendations
        title={title}
        originalTitle={tmdbPlayback.tmdbDetail?.originalTitle}
        overview={overview}
        sourceName={sourceName}
        modeLabel={modeLabel}
        releaseDate={tmdbPlayback.tmdbDetail?.releaseDate}
        rating={tmdbPlayback.tmdbDetail?.voteAverage}
        posterPath={tmdbPlayback.tmdbDetail?.posterPath}
        cmsCover={detail.videoInfo?.cover}
        tmdbMediaType={tmdbMediaType}
        seasonCount={seasonCount}
        episodeCount={episodeCount}
        detailLink={detailLink}
        showRecommendations={isTmdbRoute}
        favoriteAction={
          isCmsRoute
            ? {
                active: cmsFavoriteActive,
                onToggle: handleToggleCmsFavorite,
              }
            : isTmdbRoute && tmdbMediaType
              ? {
                  active: tmdbFavoriteActive,
                  onToggle: handleToggleTmdbFavorite,
                }
              : undefined
        }
        recommendations={recommendationItems}
      />
    </div>
  )
}
