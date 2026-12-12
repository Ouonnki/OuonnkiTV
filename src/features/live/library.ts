import { useState } from 'react'
import { toast } from 'sonner'
import { accountKey } from '@/shared/lib/household'
import { canManageLive } from './liveSettings'
import { webUrl, type Channel, type Guide } from './playlist'

interface Library {
  channels: Channel[]
  guide: Guide
  favorites: string[]
  recent: string[]
}

const key = accountKey('ouonnki-tv-live-library')
const empty: Library = { channels: [], guide: {}, favorites: [], recent: [] }

function load(): Library {
  if (!canManageLive()) return empty
  try {
    const parsed: Library = JSON.parse(localStorage.getItem(key) || 'null')
    if (!parsed) return empty
    if (
      !Array.isArray(parsed.channels) ||
      !Array.isArray(parsed.favorites) ||
      !Array.isArray(parsed.recent)
    )
      return empty
    return {
      ...parsed,
      guide: parsed.guide ?? {},
      channels: parsed.channels.filter(channel => webUrl(channel.url)),
    }
  } catch {
    return empty
  }
}

/** 独立于点播的本机列表，不向同步接口传递频道地址。 */
export function useLiveLibrary() {
  const [library, setLibrary] = useState(load)

  function save(next: Library) {
    if (!canManageLive()) return false
    try {
      localStorage.setItem(key, JSON.stringify(next))
      setLibrary(next)
      return true
    } catch {
      toast.error('本机存储空间不足，未覆盖现有数据。请缩小导入范围或清理浏览器存储。')
      return false
    }
  }

  function replace(channels: Channel[]) {
    const kept = new Set(channels.map(channel => channel.id))
    return save({
      channels,
      guide: Object.fromEntries(Object.entries(library.guide).filter(([id]) => kept.has(id))),
      favorites: library.favorites.filter(id => kept.has(id)),
      recent: library.recent.filter(id => kept.has(id)),
    })
  }

  function toggleFavorite(id: string) {
    const favorites = library.favorites.includes(id)
      ? library.favorites.filter(item => item !== id)
      : [id, ...library.favorites]
    save({ ...library, favorites })
  }

  function played(id: string) {
    if (library.recent[0] === id) return
    const recent = [id, ...library.recent.filter(item => item !== id)].slice(0, 50)
    save({ ...library, recent })
  }

  return {
    ...library,
    replace,
    toggleFavorite,
    played,
    setGuide: (guide: Guide) => save({ ...library, guide }),
    clearRecent: () => save({ ...library, recent: [] }),
  }
}
