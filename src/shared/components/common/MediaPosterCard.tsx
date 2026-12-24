import { ImageOff, Play } from 'lucide-react'
import { useState } from 'react'
import { NavLink } from 'react-router'
import { AspectRatio } from '@/shared/components/ui/aspect-ratio'
import type { SourceColorScheme } from '@/shared/lib/source-colors'

interface MediaPosterCardProps {
  /** 链接地址 */
  to: string
  /** 仅在当前导航中传递的播放信息，不改变原始链接。 */
  state?: unknown
  /** 海报图片 URL */
  posterUrl?: string | null
  /** 标题 */
  title: string
  /** 海报比例，默认 2/3 */
  aspectRatio?: number
  /** 是否显示标题，默认 true */
  showTitle?: boolean
  /** 年份 - 显示在左上角 */
  year?: string | number
  /** 右上角标签 */
  topRightLabel?: string
  /** 右上角标签配色方案（不传则使用默认黄色） */
  topRightLabelColorScheme?: SourceColorScheme
  /** 评分 (0-10) - 显示在右下角 */
  rating?: number
  /** 多选时给左上角复选框留位，年份移至标题行。 */
  selectionMode?: boolean
  /** 跨路由恢复遥控焦点时使用的稳定作品标识。 */
  cardKey?: string
}

/**
 * MediaPosterCard - 媒体海报卡片组件
 * 通用的海报卡片，支持海报显示、hover 效果、播放按钮遮罩
 */
export function MediaPosterCard({
  to,
  state,
  posterUrl,
  title,
  aspectRatio = 2 / 3,
  showTitle = true,
  year,
  topRightLabel,
  topRightLabelColorScheme,
  rating,
  selectionMode = false,
  cardKey,
}: MediaPosterCardProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null)

  // 自定义源配色优先，默认回退到主题 token
  const labelStyle = topRightLabelColorScheme
    ? {
        backgroundColor: `rgb(${topRightLabelColorScheme.bg})`,
        color: `rgb(${topRightLabelColorScheme.text})`,
      }
    : { backgroundColor: 'var(--badge-source-bg)', color: 'var(--badge-source-fg)' }
  return (
    <NavLink
      to={to}
      state={state}
      data-tv-card=""
      data-tv-card-key={cardKey}
      className="block rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className={selectionMode ? 'cursor-pointer' : 'group cursor-pointer'}>
        {/* 海报卡片 */}
        <div className="relative overflow-hidden rounded-lg">
          <AspectRatio ratio={aspectRatio}>
            {posterUrl && failedUrl !== posterUrl ? (
              <img
                className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-110 motion-reduce:transition-none"
                src={posterUrl}
                alt={title}
                loading="lazy"
                onError={() => setFailedUrl(posterUrl)}
              />
            ) : (
              <div className="bg-muted text-muted-foreground-strong flex h-full w-full flex-col items-center justify-center gap-2 text-xs">
                <ImageOff aria-hidden className="size-6" />
                暂无海报
              </div>
            )}
            
            {/* 上下遮罩 - 增强文字可读性 */}
            <div className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/60 to-transparent transition-opacity duration-300 group-hover:opacity-0 motion-reduce:transition-none" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/60 to-transparent transition-opacity duration-300 group-hover:opacity-0 motion-reduce:transition-none" />

            {/* 信息徽标 */}
            {year && !selectionMode && (
              <div className="absolute left-1 top-1 rounded px-1.5 py-0.5 text-[10px] items-center font-medium text-white/90 transition-opacity duration-300 group-hover:opacity-0 motion-reduce:transition-none">
                {year}
              </div>
            )}

            {topRightLabel && (
              <div
                className="absolute right-0 top-0 max-w-[calc(100%-3rem)] truncate rounded-bl-md rounded-tr-lg px-2 py-0.5 text-[10px] font-medium shadow-sm transition-opacity duration-300 group-hover:opacity-0 motion-reduce:transition-none"
                style={labelStyle}
              >
                {topRightLabel}
              </div>
            )}

            {rating !== undefined && rating > 0 && (
              <div className="text-rating absolute right-1 bottom-1 flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-bold transition-opacity duration-300 group-hover:opacity-0 motion-reduce:transition-none">
                <span>★</span>
                <span>{rating.toFixed(1)}</span>
              </div>
            )}
          </AspectRatio>
          {/* Hover 全卡片遮罩 + 播放按钮 */}
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition-opacity duration-300 group-hover:opacity-100 motion-reduce:transition-none">
            <div className="flex size-12 items-center justify-center rounded-full bg-white/90 text-black shadow-lg">
              <Play className="size-6 fill-current" />
            </div>
          </div>
        </div>
        {/* 标题 - 卡片下方 */}
        {showTitle && (
          <div className="mt-2 flex items-center gap-1.5 px-0.5">
            <p className="text-primary line-clamp-1 min-w-0 text-sm font-medium">{title}</p>
            {selectionMode && year && <span className="text-muted-foreground shrink-0 text-xs">{year}</span>}
          </div>
        )}
      </div>
    </NavLink>
  )
}
