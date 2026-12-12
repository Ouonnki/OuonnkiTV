import { useEffect, useMemo, useState } from 'react'
import { useCmsClient } from '@/shared/hooks'
import { useApiStore } from '@/shared/store/apiStore'
import { useSettingStore } from '@/shared/store/settingStore'
import { startDirectSearch, type DirectSearchSnapshot } from './directSearch.utils'

export function useDirectSearch(query: string) {
  const client = useCmsClient()
  const videoAPIs = useApiStore(state => state.videoAPIs)
  const concurrency = useSettingStore(state => state.network.concurrencyLimit)
  const request = useMemo(
    () => ({ client, query, sources: videoAPIs.filter(source => source.isEnabled), concurrency }),
    [client, query, videoAPIs, concurrency],
  )
  const [response, setResponse] = useState<{
    request: typeof request
    snapshot: DirectSearchSnapshot
  }>()

  useEffect(() => {
    return startDirectSearch(request, snapshot => setResponse({ request, snapshot }))
  }, [request])

  // 搜索词或视频源变化的首帧也不能展示上一次查询的结果与操作。
  return response?.request === request ? response.snapshot : undefined
}
