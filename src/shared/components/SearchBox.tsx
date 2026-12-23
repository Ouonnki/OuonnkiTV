import { useEffect, useState } from 'react'
import { Search, X, ArrowLeft } from 'lucide-react'
import { motion } from 'framer-motion'

import { Input } from '@/shared/components/ui/input'
import { Button } from '@/shared/components/ui/button'
import { Popover, PopoverContent, PopoverAnchor } from '@/shared/components/ui/popover'
import { useSearch } from '@/shared/hooks'
import { useSearchDropdown } from '@/shared/hooks/useSearchDropdown'
import { ScrollArea } from '@/shared/components/ui/scroll-area'
import { SearchSuggestions } from './common/SearchSuggestions'

// 创建支持 motion 的 Button 组件
const MotionButton = motion.create(Button)

interface SearchBoxProps {
  /** 移动端搜索框展开状态变化回调，用于父组件调整布局 */
  onMobileSearchChange?: (isOpen: boolean) => void
}

export default function SearchBox({ onMobileSearchChange }: SearchBoxProps) {
  const { search: searchQuery, searchMovie } = useSearch()
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false)
  const dropdown = useSearchDropdown(searchQuery, query => {
    searchMovie(query)
    if (isMobileSearchOpen) {
      setIsMobileSearchOpen(false)
      onMobileSearchChange?.(false)
    }
  })
  const { inputRef, expanded: shouldShowDropdown } = dropdown
  const inputContent = dropdown.inputProps.value

  useEffect(() => {
    if (isMobileSearchOpen) inputRef.current?.focus()
  }, [isMobileSearchOpen, inputRef])

  const openMobileSearch = () => {
    setIsMobileSearchOpen(true)
    onMobileSearchChange?.(true)
  }

  const closeMobileSearch = () => {
    dropdown.close()
    setIsMobileSearchOpen(false)
    onMobileSearchChange?.(false)
  }

  const dropdownContent = (
    <ScrollArea className="max-h-[min(25rem,var(--radix-popover-content-available-height))] px-3 py-1">
      <SearchSuggestions {...dropdown.listProps} />
    </ScrollArea>
  )

  return (
    <>
      {/* 移动端搜索模式下的返回按钮 */}
      <div
        inert={!isMobileSearchOpen}
        aria-hidden={!isMobileSearchOpen}
        className={`absolute left-2 transition-all duration-300 ease-out sm:hidden ${
          isMobileSearchOpen
            ? 'translate-x-0 opacity-100'
            : 'pointer-events-none -translate-x-4 opacity-0'
        }`}
      >
        <Button size="icon" variant="ghost" aria-label="关闭搜索" className="size-9" onClick={closeMobileSearch}>
          <ArrowLeft className="text-primary" size={20} />
        </Button>
      </div>

      {/* 搜索框容器 */}
      <div ref={dropdown.comboRef} onBlur={dropdown.onBlur} className="flex flex-auto items-center">
        {/* 桌面端搜索框 */}
        <Popover open={shouldShowDropdown && !isMobileSearchOpen}>
          <PopoverAnchor asChild>
            <div className="search-field relative hidden w-full rounded-full sm:flex">
              <Search
                className="text-muted-foreground absolute top-1/2 left-3 -translate-y-1/2"
                size={18}
              />
              <Input
                ref={!isMobileSearchOpen ? inputRef : null}
                {...dropdown.inputProps}
                aria-label="搜索"
                placeholder="搜索"
                className="h-9 rounded-full rounded-r-none pr-8 pl-10 overflow-ellipsis focus-visible:ring-2"
              />
              {inputContent.length > 0 && (
                <button
                  type="button"
                  aria-label="清除搜索"
                  onClick={dropdown.clear}
                  className="text-muted-foreground hover:text-foreground focus-visible:ring-ring absolute top-1/2 right-[88px] flex size-6 -translate-y-1/2 items-center justify-center rounded-full transition-colors focus-visible:ring-2 focus-visible:outline-none"
                >
                  <X size={16} />
                </button>
              )}
              <Button
                disabled={!inputContent.trim()}
                aria-label="搜索"
                className="h-9 w-20 rounded-full rounded-l-none bg-border hover:bg-accent"
                onClick={() => dropdown.submit(inputContent)}
              >
                <Search className="text-primary" size={20} />
              </Button>
            </div>
          </PopoverAnchor>
          <PopoverContent
            ref={dropdown.popoverRef}
            className="w-[var(--radix-popover-trigger-width)] p-0"
            align="start"
            sideOffset={8}
            onOpenAutoFocus={e => e.preventDefault()}
          >
            {dropdownContent}
          </PopoverContent>
        </Popover>

        {/* 移动端展开的搜索框 */}
        <Popover open={shouldShowDropdown && isMobileSearchOpen}>
          <PopoverAnchor asChild>
            <div
              inert={!isMobileSearchOpen}
              aria-hidden={!isMobileSearchOpen}
              className={`absolute right-4 left-12 transition-all duration-300 ease-out sm:hidden ${
                isMobileSearchOpen
                  ? 'scale-100 opacity-100'
                  : 'pointer-events-none scale-95 opacity-0'
              }`}
            >
              <div className="search-field relative flex w-full rounded-full">
                <Search
                  className="text-muted-foreground absolute top-1/2 left-3 z-10 -translate-y-1/2"
                  size={18}
                />
                <Input
                  ref={isMobileSearchOpen ? inputRef : null}
                  {...dropdown.inputProps}
                  aria-label="搜索"
                  placeholder="搜索"
                  className="h-9 rounded-full rounded-r-none pr-8 pl-10 overflow-ellipsis focus-visible:ring-2"
                />
                {inputContent.length > 0 && (
                  <button
                    type="button"
                    aria-label="清除搜索"
                    onClick={dropdown.clear}
                    className="text-muted-foreground hover:text-foreground focus-visible:ring-ring absolute top-1/2 right-[56px] z-10 flex size-6 -translate-y-1/2 items-center justify-center rounded-full transition-colors focus-visible:ring-2 focus-visible:outline-none"
                  >
                    <X size={16} />
                  </button>
                )}
                <MotionButton
                  disabled={!inputContent.trim()}
                  aria-label="搜索"
                  className="h-9 w-12 rounded-full rounded-l-none bg-border hover:bg-accent"
                  onClick={() => dropdown.submit(inputContent)}
                  layout
                >
                  {isMobileSearchOpen && (
                    <motion.span layoutId="mobile-search-icon">
                      <Search className="text-primary" size={18} />
                    </motion.span>
                  )}
                </MotionButton>
              </div>
            </div>
          </PopoverAnchor>
          <PopoverContent
            ref={dropdown.popoverRef}
            className="w-[calc(100vw-64px)] p-0"
            align="start"
            sideOffset={8}
            onOpenAutoFocus={e => e.preventDefault()}
          >
            {dropdownContent}
          </PopoverContent>
        </Popover>
      </div>

      {/* 移动端搜索触发按钮 */}
      <Button
        aria-label="打开搜索"
        inert={isMobileSearchOpen}
        aria-hidden={isMobileSearchOpen}
        size="icon"
        variant="ghost"
        className={`size-7 sm:hidden ${isMobileSearchOpen ? 'invisible' : ''}`}
        onClick={openMobileSearch}
      >
        {!isMobileSearchOpen && (
          <motion.span layoutId="mobile-search-icon">
            <Search className="text-primary" size={20} />
          </motion.span>
        )}
      </Button>

      {/* 用于传递移动端搜索状态给父组件的隐藏元素 */}
      <input type="hidden" data-mobile-search-open={isMobileSearchOpen} />
    </>
  )
}

export { SearchBox }
export type { SearchBoxProps }
