import { useCallback, useEffect, useId, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react'
import { useSearchHistory, useSearchSuggestions } from '@/shared/hooks'

/** 顶栏和搜索中心共用键盘选择；鼠标悬停只改变样式，不改变提交或删除目标。 */
export function useSearchDropdown(initialQuery: string, onSearch: (query: string) => void, hideHistory = false) {
  const { searchHistory, removeSearchHistoryItem } = useSearchHistory()
  const { suggestions, isLoading, fetchSuggestions, clearSuggestions } = useSearchSuggestions(searchHistory)
  const [value, setValue] = useState(initialQuery)
  const [open, setOpen] = useState(false)
  const [index, setIndex] = useState(-1)
  const inputRef = useRef<HTMLInputElement>(null)
  const comboRef = useRef<HTMLDivElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const listboxId = useId()
  const history = !value.trim()
  const items = history ? (hideHistory ? [] : searchHistory) : suggestions
  const expanded = open && (items.length > 0 || isLoading)
  const selected = expanded ? items[index] : undefined
  const activeId = selected ? `${listboxId}-${index}` : undefined

  useEffect(() => {
    setValue(initialQuery)
    setIndex(-1)
    clearSuggestions()
  }, [initialQuery, clearSuggestions])

  const close = useCallback(() => {
    setOpen(false)
    setIndex(-1)
    clearSuggestions()
  }, [clearSuggestions])

  const outside = useCallback((target: Node) =>
    !comboRef.current?.contains(target) && !popoverRef.current?.contains(target), [])

  useEffect(() => {
    if (!open) return
    const dismiss = (event: PointerEvent) => {
      if (outside(event.target as Node)) close()
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [open, close, outside])

  const onBlur = (event: FocusEvent) => {
    if (event.relatedTarget instanceof Node && outside(event.relatedTarget)) close()
  }

  const change = (next: string) => {
    setValue(next)
    setIndex(-1)
    setOpen(true)
    if (next.trim()) fetchSuggestions(next)
    else clearSuggestions()
  }

  const submit = (query: string) => {
    if (!query.trim()) return
    setValue(query)
    close()
    onSearch(query)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey) return
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        if (!items.length) return
        event.preventDefault()
        setOpen(true)
        const last = items.length - 1
        if (event.key === 'ArrowDown') setIndex(selected ? Math.min(index + 1, last) : 0)
        else setIndex(selected ? Math.max(index - 1, 0) : last)
        break
      }
      case 'Delete': {
        if (!selected || !('content' in selected) || !activeId) return
        event.preventDefault()
        if (event.repeat) return
        const row = document.getElementById(activeId)
        const viewport = row?.closest('[data-slot="scroll-area-viewport"]')?.getBoundingClientRect()
        if (!row || !viewport) return
        // 手动滚动后，先找回高亮行，不删除看不见的记录。
        const rect = row.getBoundingClientRect()
        if (!rect.height || rect.top < viewport.top - 1 || rect.bottom > viewport.bottom + 1) {
          row.scrollIntoView({ block: 'nearest' })
          return
        }
        removeSearchHistoryItem(selected.id)
        setIndex(Math.min(index, items.length - 2))
        break
      }
      case 'Enter':
        event.preventDefault()
        submit(selected ? ('content' in selected ? selected.content : selected.title) : value)
        break
      case 'Escape':
        if (!expanded) return
        event.preventDefault()
        setOpen(false)
        setIndex(-1)
        break
    }
  }

  return {
    inputRef,
    comboRef,
    popoverRef,
    onBlur,
    expanded,
    close,
    submit,
    clear: () => {
      change('')
      inputRef.current?.focus()
    },
    inputProps: {
      value,
      role: 'combobox',
      'aria-expanded': expanded,
      'aria-controls': expanded && items.length ? listboxId : undefined,
      'aria-autocomplete': 'list' as const,
      'aria-activedescendant': activeId,
      onFocus: () => setOpen(true),
      onKeyDown,
      onChange: (event: React.ChangeEvent<HTMLInputElement>) => change(event.target.value),
    },
    listProps: {
      listboxId,
      items,
      activeId,
      loading: isLoading,
      onSelect: submit,
      onDelete: (id: string) => {
        setIndex(-1)
        removeSearchHistoryItem(id)
        inputRef.current?.focus()
      },
    },
  }
}
