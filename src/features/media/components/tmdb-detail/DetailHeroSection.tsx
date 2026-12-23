import { motion } from 'framer-motion'
import {
  ArrowLeft,
  CalendarDays,
  Clock3,
  ExternalLink,
  Film,
  Flame,
  Heart,
  Play,
  Star,
  Tv,
} from 'lucide-react'
import { getBackdropUrl, getPosterUrl } from '@/shared/lib/tmdb'
import type { TmdbMediaItem, TmdbMediaType } from '@/shared/types/tmdb'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import type { DetailImage, TmdbRichDetail } from './types'

interface DetailHeroSectionProps {
  detail: Pick<
    TmdbMediaItem,
    'title' | 'overview' | 'posterPath' | 'backdropPath' | 'releaseDate' | 'voteAverage' | 'popularity'
  >
  richDetail: TmdbRichDetail
  tmdbType: TmdbMediaType
  releaseYear: string
  runtimeLabel: string
  adultLevel: string
  heroLogo: DetailImage | null
  favorited: boolean
  onBack: () => void
  onPlayNow: () => void
  onContinueWatching?: () => void
  continueWatchingLabel?: string
  continueWatchingProgressLabel?: string
  onToggleFavorite: () => void
}

export function DetailHeroSection({
  detail,
  richDetail,
  tmdbType,
  releaseYear,
  runtimeLabel,
  adultLevel,
  heroLogo,
  favorited,
  onBack,
  onPlayNow,
  onContinueWatching,
  continueWatchingLabel,
  continueWatchingProgressLabel,
  onToggleFavorite,
}: DetailHeroSectionProps) {
  const heroBadgeClass =
    'h-6 gap-1 px-2 text-[10px] leading-none text-white [&_svg]:size-3 md:h-7 md:gap-1.5 md:px-2.5 md:text-xs md:[&_svg]:size-3.5'
  const playNowLabel = onContinueWatching ? '从头播放' : '立即播放'

  return (
    <section className="relative overflow-hidden rounded-lg">
      <div className="absolute inset-0 bg-gradient-to-br from-zinc-800 to-zinc-950" />
      {detail.backdropPath && (
        <img
          src={getBackdropUrl(detail.backdropPath, 'w1280')}
          alt=""
          key={detail.backdropPath}
          onError={event => { event.currentTarget.hidden = true }}
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}

      <div className="absolute inset-0 bg-gradient-to-r from-black/90 via-black/65 via-50% to-black/20" />
      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-transparent" />
      <div className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/80 via-black/60 to-transparent" />

      <div className="absolute inset-x-4 top-4 z-20 flex items-center gap-1">
        <Button
          variant="ghost"
          onClick={onBack}
          className="mr-auto h-11 rounded-full px-3 text-white/90 hover:bg-white/15 hover:text-white focus-visible:ring-white motion-reduce:transition-none md:h-9"
        >
          <ArrowLeft className="size-4" />
          返回
        </Button>
        {richDetail.homepage && (
          <Button
            asChild
            variant="ghost"
            className="h-11 rounded-full px-2 text-white hover:bg-white/15 hover:text-white focus-visible:ring-white motion-reduce:transition-none md:h-9 md:px-3"
          >
            <a href={richDetail.homepage} target="_blank" rel="noreferrer">
              <ExternalLink className="size-4" />
              <span className="md:hidden">官网</span>
              <span className="hidden md:inline">官方页面</span>
            </a>
          </Button>
        )}
        <Button
          variant="ghost"
          className="h-11 gap-1 rounded-full px-2 text-white hover:bg-white/15 hover:text-white focus-visible:ring-white md:hidden"
          onClick={onToggleFavorite}
          aria-label={favorited ? '取消收藏' : '加入收藏'}
        >
          <motion.span
            key={favorited ? 'mobile-favorited' : 'mobile-unfavorited'}
            initial={{ scale: 0.65, rotate: -14, opacity: 0.6 }}
            animate={{ scale: 1, rotate: 0, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 400, damping: 30 }}
          >
            <Heart
              className={`size-4 transition-colors motion-reduce:transition-none ${favorited ? 'fill-accent-play text-accent-play' : ''}`}
            />
          </motion.span>
          <span className="text-xs font-medium">{favorited ? '已收藏' : '收藏'}</span>
        </Button>
      </div>

      <div className="relative z-10 flex min-h-[420px] flex-col justify-end gap-5 px-4 pt-20 pb-4 sm:min-h-[460px] sm:px-5 sm:pb-5 md:min-h-[620px] md:gap-6 md:px-8 md:pb-8 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex min-w-0 flex-col gap-4 wrap-anywhere md:max-w-2xl">
          <div className="space-y-3">
            {heroLogo ? (
              <img
                src={getPosterUrl(heroLogo.file_path, 'w500')}
                alt={detail.title}
                className="max-h-24 max-w-[78vw] object-contain sm:max-w-[320px] md:max-h-36 md:max-w-[420px]"
              />
            ) : (
              <h1 className="text-3xl leading-tight font-bold text-balance text-white md:text-5xl">{detail.title}</h1>
            )}
            {richDetail.tagline && <p className="text-sm italic text-white/80 md:text-base">{richDetail.tagline}</p>}
          </div>

          <div className="flex items-center gap-1.5 overflow-hidden text-xs md:hidden">
            <Badge className={`${heroBadgeClass} shrink-0 bg-white/20`}>
              {tmdbType === 'movie' ? (
                <>
                  <Film />
                  电影
                </>
              ) : (
                <>
                  <Tv />
                  剧集
                </>
              )}
            </Badge>
            {releaseYear && (
              <Badge className={`${heroBadgeClass} shrink-0 bg-white/20`}>
                <CalendarDays />
                {releaseYear}
              </Badge>
            )}
            {detail.voteAverage > 0 ? (
              <Badge className={`${heroBadgeClass} shrink-0 bg-white/20`}>
                <Star className="text-rating fill-current" />
                {detail.voteAverage.toFixed(1)}
              </Badge>
            ) : (
              <Badge className={`${heroBadgeClass} shrink-0 bg-white/20`}>
                <Flame className="text-status-pending" />
                {detail.popularity.toFixed(1)}
              </Badge>
            )}
            {adultLevel && (
              <Badge
                className={`${heroBadgeClass} shrink-0 ${
                  adultLevel === 'NSFW'
                    ? 'bg-red-500/80'
                    : 'bg-emerald-700/85'
                }`}
              >
                {adultLevel}
              </Badge>
            )}
          </div>

          <div className="hidden flex-wrap items-center gap-2 text-sm md:flex">
            <Badge className={`${heroBadgeClass} bg-white/20 hover:bg-white/30`}>
              {tmdbType === 'movie' ? (
                <>
                  <Film />
                  电影
                </>
              ) : (
                <>
                  <Tv />
                  剧集
                </>
              )}
            </Badge>
            {releaseYear && (
              <Badge className={`${heroBadgeClass} bg-white/20 hover:bg-white/30`}>
                <CalendarDays />
                {releaseYear}
              </Badge>
            )}
            {detail.voteAverage > 0 && (
              <Badge className={`${heroBadgeClass} bg-white/20 hover:bg-white/30`}>
                <Star className="text-rating fill-current" />
                {detail.voteAverage.toFixed(1)}
              </Badge>
            )}
            <Badge className={`${heroBadgeClass} bg-white/20 hover:bg-white/30`}>
              <Flame className="text-status-pending" />
              热度 {detail.popularity.toFixed(1)}
            </Badge>
            {adultLevel && (
              <Badge
                className={`${heroBadgeClass} ${
                  adultLevel === 'NSFW'
                    ? 'bg-red-500/80 hover:bg-red-500'
                    : 'bg-emerald-700/85 hover:bg-emerald-700'
                }`}
              >
                {adultLevel}
              </Badge>
            )}
            {runtimeLabel && (
              <Badge className={`${heroBadgeClass} bg-white/20 hover:bg-white/30`}>
                <Clock3 />
                {runtimeLabel}
              </Badge>
            )}
            {tmdbType === 'tv' && (
              <Badge className={`${heroBadgeClass} bg-white/20 hover:bg-white/30`}>
                {richDetail.number_of_seasons || 0} 季 / {richDetail.number_of_episodes || 0} 集
              </Badge>
            )}
          </div>

          <p className="line-clamp-2 text-sm leading-6 text-white/85 md:line-clamp-4 md:text-base">{detail.overview || '暂无简介'}</p>

          <div className="flex flex-wrap gap-3">
            {onContinueWatching ? (
              <Button
                className="group bg-accent-play text-accent-play-foreground hover:bg-[color-mix(in_oklab,var(--accent-play)_85%,black)] relative h-11 rounded-full font-semibold shadow-lg md:h-9"
                onClick={onContinueWatching}
              >
                <span className={`inline-flex items-center gap-1.5 transition-opacity duration-200 motion-reduce:transition-none ${continueWatchingProgressLabel ? 'sm:group-hover:opacity-0' : ''}`}>
                  <Play className="size-4 fill-current" />
                  继续观看
                  {continueWatchingLabel ? (
                    <span className="hidden sm:inline">· {continueWatchingLabel}</span>
                  ) : null}
                </span>
                {continueWatchingProgressLabel ? (
                  <span className="pointer-events-none absolute inset-0 hidden items-center justify-center text-xs font-semibold opacity-0 transition-opacity duration-200 group-hover:opacity-100 motion-reduce:transition-none sm:flex">
                    {continueWatchingProgressLabel}
                  </span>
                ) : null}
              </Button>
            ) : null}
            <Button
              className="h-11 rounded-full bg-white font-semibold text-black shadow-lg hover:bg-white/90 md:h-9"
              data-tv-play=""
              onClick={onPlayNow}
            >
              <Play className="size-4" />
              {playNowLabel}
            </Button>
            <Button
              variant="outline"
              className="hidden rounded-full border-white/35 bg-white/12 font-semibold text-white hover:bg-white/20 hover:text-white md:inline-flex"
              onClick={onToggleFavorite}
            >
              <motion.span
                key={favorited ? 'favorited' : 'unfavorited'}
                initial={{ scale: 0.65, rotate: -14, opacity: 0.6 }}
                animate={{ scale: 1, rotate: 0, opacity: 1 }}
                transition={{ type: 'spring', stiffness: 400, damping: 30 }}
              >
                <Heart
                  className={`size-4 transition-colors motion-reduce:transition-none ${favorited ? 'fill-accent-play text-accent-play' : ''}`}
                />
              </motion.span>
              {favorited ? '已加入收藏' : '加入收藏'}
            </Button>
          </div>
        </div>

        <div className="hidden w-36 shrink-0 overflow-hidden rounded-lg border border-white/20 shadow-xl lg:block">
          {detail.posterPath ? (
            <img
              src={getPosterUrl(detail.posterPath, 'w342')}
              alt={detail.title}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="bg-muted text-muted-foreground flex aspect-[2/3] items-center justify-center text-xs">无海报</div>
          )}
        </div>
      </div>
    </section>
  )
}
