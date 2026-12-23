import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import type { TmdbFilterOptions } from '@/shared/types/tmdb'
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from '@/shared/components/ui/drawer'
import { FilterChip } from './MediaTypeFilter'
import { WrapFilterRow } from './CountryFilter'

interface YearFilterProps {
  /** 可用年份列表 */
  years: number[]
  /** 当前筛选条件 */
  filterOptions: TmdbFilterOptions
  /** 筛选条件变更回调 */
  onFilterChange: (options: Partial<TmdbFilterOptions>) => void
}

/**
 * 年份筛选组件
 * 移动端显示最近年份，其余年份保留在抽屉中
 */
export function YearFilter({ years, filterOptions, onFilterChange }: YearFilterProps) {
  const [isYearDrawerOpen, setIsYearDrawerOpen] = useState(false)

  const drawerYears = years.length ? years : Array.from({ length: 20 }, (_, i) => new Date().getFullYear() - i)
  const mobileYears = drawerYears.slice(0, 2)
  const desktopYears = years.length ? years : drawerYears.slice(0, 10)

  // 计算更多按钮是否应显示选中状态
  const isMoreSelected =
    filterOptions.releaseYear !== undefined && !mobileYears.includes(filterOptions.releaseYear)

  return (
    <>
      <div className="md:hidden">
        <WrapFilterRow label="年份">
          <FilterChip
            label="全部"
            isSelected={!filterOptions.releaseYear}
            onClick={() => onFilterChange({ releaseYear: undefined })}
          />
          {mobileYears.map(year => (
            <FilterChip
              key={year}
              label={String(year)}
              isSelected={filterOptions.releaseYear === year}
              onClick={() => onFilterChange({ releaseYear: year })}
            />
          ))}
          {drawerYears.length > mobileYears.length && (
            <Drawer open={isYearDrawerOpen} onOpenChange={setIsYearDrawerOpen}>
              <DrawerTrigger asChild>
                <div>
                  <MoreButton
                    count={drawerYears.length - mobileYears.length}
                    isSelected={isMoreSelected}
                  />
                </div>
              </DrawerTrigger>
              <DrawerContent className="max-h-[70vh]">
                <DrawerHeader>
                  <DrawerTitle>选择年份</DrawerTitle>
                </DrawerHeader>
                <div className="overflow-y-auto p-4">
                  <div className="flex flex-wrap gap-2">
                    <FilterChip
                      label="全部年份"
                      isSelected={!filterOptions.releaseYear}
                      onClick={() => {
                        onFilterChange({ releaseYear: undefined })
                        setIsYearDrawerOpen(false)
                      }}
                    />
                    {drawerYears.map(year => (
                      <FilterChip
                        key={year}
                        label={String(year)}
                        isSelected={filterOptions.releaseYear === year}
                        onClick={() => {
                          onFilterChange({ releaseYear: year })
                          setIsYearDrawerOpen(false)
                        }}
                      />
                    ))}
                  </div>
                </div>
              </DrawerContent>
            </Drawer>
          )}
        </WrapFilterRow>
      </div>

      {/* 桌面端：前10个年份 */}
      <div className="hidden md:block">
        <WrapFilterRow label="年份">
          <FilterChip
            label="全部"
            isSelected={!filterOptions.releaseYear}
            onClick={() => onFilterChange({ releaseYear: undefined })}
          />
          {desktopYears.map(year => (
            <FilterChip
              key={year}
              label={String(year)}
              isSelected={filterOptions.releaseYear === year}
              onClick={() => onFilterChange({ releaseYear: year })}
            />
          ))}
        </WrapFilterRow>
      </div>
    </>
  )
}

interface MoreButtonProps {
  count: number
  isSelected?: boolean
}

/**
 * MoreButton - 更多按钮组件
 */
function MoreButton({ count, isSelected }: MoreButtonProps) {
  return (
    <button
      type="button"
      className={`flex shrink-0 items-center gap-1 rounded-full border px-2 py-1.5 text-sm font-medium outline-none transition-all motion-reduce:transition-none focus-visible:ring-2 focus-visible:ring-ring ${
        isSelected
          ? 'border-primary bg-primary text-primary-foreground'
          : 'border-border bg-background text-muted-foreground hover:border-primary hover:text-primary'
      }`}
    >
      <span>更多</span>
      <span className="max-sm:sr-only text-xs">({count})</span>
      <ChevronRight className="size-3" />
    </button>
  )
}
