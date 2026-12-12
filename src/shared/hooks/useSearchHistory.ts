import { useSearchStore } from '@/shared/store/searchStore'
import { useSettingStore } from '@/shared/store/settingStore'

export const useSearchHistory = () => {
  const { searchHistory, addSearchHistoryItem, removeSearchHistoryItem, clearSearchHistory } =
    useSearchStore()
  const showHistory = useSettingStore(
    state => state.search.isSearchHistoryEnabled && state.search.isSearchHistoryVisible,
  )

  return {
    // 历史列表和输入联想共享同一个可见性判断。
    searchHistory: showHistory ? searchHistory : [],
    addSearchHistoryItem,
    removeSearchHistoryItem,
    clearSearchHistory,
  }
}
