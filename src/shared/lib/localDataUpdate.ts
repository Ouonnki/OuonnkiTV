import { useFavoritesStore } from '@/features/favorites/store/favoritesStore'
import { useApiStore } from '@/shared/store/apiStore'
import { useSearchStore } from '@/shared/store/searchStore'
import { useSettingStore } from '@/shared/store/settingStore'
import { useSubscriptionStore } from '@/shared/store/subscriptionStore'
import { useViewingHistoryStore } from '@/shared/store/viewingHistoryStore'
import { useTombstoneStore } from '@/shared/sync/tombstoneStore'

function checkpoint<T>(store: { getState(): T; setState(state: T): void }) {
  const before = store.getState()
  return () => {
    if (store.getState() !== before) store.setState(before)
  }
}

/** 批量导入与重关联只在同一同步调用栈中写入。空间不足时回滚，避免部分结果进入同步队列。 */
export function updateLocalData(write: () => void, releaseBackup?: () => void) {
  const restore = [
    checkpoint(useSettingStore),
    checkpoint(useApiStore),
    checkpoint(useSubscriptionStore),
    checkpoint(useFavoritesStore),
    checkpoint(useViewingHistoryStore),
    checkpoint(useSearchStore),
    checkpoint(useTombstoneStore),
  ]
  if (releaseBackup) restore.push(releaseBackup)
  try {
    write()
  } catch {
    let rollbackFailed = false
    for (const rollback of restore.reverse()) {
      try {
        rollback()
      } catch {
        rollbackFailed = true
      }
    }
    throw new Error(
      rollbackFailed
        ? '本地存储异常，部分数据无法恢复。请先导出备份并检查存储权限。'
        : '写入失败，已保留原数据。请检查浏览器剩余空间。',
    )
  }
}
