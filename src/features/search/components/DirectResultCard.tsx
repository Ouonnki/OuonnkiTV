import { CaretDown, Play } from '@phosphor-icons/react'
import { NavLink } from 'react-router'
import { MediaPosterCard } from '@/shared/components/common/MediaPosterCard'
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/components/ui/popover'
import { buildCmsPlayPath } from '@/shared/lib/routes'
import { getSourceColorScheme } from '@/shared/lib/source-colors'
import type { DirectCard } from '../lib/directResults'

/** 海报始终可直接打开，另外提供同片各来源的直达入口。 */
export function DirectResultCard({ card }: { card: DirectCard }) {
  const { item, items, state } = card
  return (
    <div className="relative min-w-0">
      <MediaPosterCard
        to={buildCmsPlayPath(item.source_code, item.vod_id)}
        state={state}
        posterUrl={item.vod_pic}
        title={item.vod_name}
        year={item.vod_year}
        topRightLabel={state ? undefined : item.source_name}
        topRightLabelColorScheme={getSourceColorScheme(item.source_code)}
        rating={Number(item.vod_douban_score)}
        cardKey={card.key}
      />
      {state && (
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="bg-background text-foreground hover:bg-accent focus-visible:ring-ring absolute top-1 right-1 flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium shadow-sm focus-visible:ring-2"
              aria-label={`选择《${item.vod_name}》的播放源`}
              data-tv-secondary=""
            >
              {items.length} 个源
              <CaretDown aria-hidden size={12} />
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="center"
            collisionPadding={10}
            aria-label="选择播放源"
            className="max-h-[min(60dvh,var(--radix-popover-content-available-height))] w-60 max-w-[calc(100vw-2rem)] overflow-y-auto p-1"
          >
            <div className="text-muted-foreground truncate px-2 py-2 text-xs">
              {item.vod_name} · {item.vod_year}
            </div>
            {items.map(entry => (
              <NavLink
                key={entry.source_code}
                to={buildCmsPlayPath(entry.source_code, entry.vod_id)}
                state={state}
                className="hover:bg-accent focus-visible:ring-ring flex min-h-10 items-center gap-2 rounded-md px-2 text-sm focus-visible:ring-2"
              >
                <Play aria-hidden className="shrink-0" />
                <span className="min-w-0 flex-1 truncate">
                  {entry.source_name || entry.source_code}
                </span>
                {entry.source_code === item.source_code && (
                  <span className="text-muted-foreground text-xs">默认</span>
                )}
              </NavLink>
            ))}
          </PopoverContent>
        </Popover>
      )}
    </div>
  )
}
