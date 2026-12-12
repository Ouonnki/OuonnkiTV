import {
  createConcurrencyLimiter,
  type CmsClient,
  type VideoItem,
  type VideoSource,
} from '@ouonnki/cms-core'

export type SourceStatus = 'pending' | 'hit' | 'empty' | 'failed' | 'timeout'
export interface SourceProgress {
  source: VideoSource
  status: SourceStatus
  page: number
  hasMore: boolean
}

export interface DirectSearchSnapshot {
  results: VideoItem[]
  progress: SourceProgress[]
  loadMore: () => void
  retrySource: (sourceId: string) => void
}

interface DirectSearchRequest {
  client: Pick<CmsClient, 'search'>
  query: string
  sources: VideoSource[]
  concurrency: number
}

export function canRetry(status: SourceStatus) {
  return status === 'failed' || status === 'timeout'
}

/**
 * 每次查询独立管理并发、结果和每个源的页码。一个源失败时仅暂停它自己的翻页，
 * 重试成功后从原页继续，不受其他源已滚动到第几页的影响。
 */
export function startDirectSearch(
  { client, query, sources, concurrency }: DirectSearchRequest,
  update: (snapshot: DirectSearchSnapshot) => void,
) {
  const controller = new AbortController()
  const { signal } = controller
  const limit = createConcurrencyLimiter(concurrency)
  const progress = new Map<string, SourceProgress>()
  const results = new Map<string, VideoItem>()

  function publish() {
    update({
      results: [...results.values()],
      progress: [...progress.values()],
      loadMore,
      retrySource,
    })
  }

  function requestPage(source: VideoSource, page: number) {
    progress.set(source.id, { source, page, status: 'pending', hasMore: false })
    void limit(async () => {
      if (signal.aborted) return
      const result = await client.search(query, source, page, signal)
      if (signal.aborted) return

      if (!result.success) {
        progress.set(source.id, {
          source,
          page,
          status: result.timedOut ? 'timeout' : 'failed',
          hasMore: false,
        })
      } else {
        for (const item of result.items) {
          results.set(JSON.stringify([source.id, item.vod_id]), item)
        }
        // 后续空页只表示已到底，前面已返回的命中仍然有效。
        const matched = result.items.length > 0
        progress.set(source.id, {
          source,
          page,
          status: matched || page > 1 ? 'hit' : 'empty',
          hasMore: matched && page < (result.pagination?.totalPages ?? 0),
        })
      }
      publish()
    })
  }

  function retrySource(id: string) {
    const current = progress.get(id)
    if (signal.aborted || !current || !canRetry(current.status)) return
    requestPage(current.source, current.page)
    publish()
  }

  function loadMore() {
    if (signal.aborted) return
    const current = [...progress.values()]
    if (current.some(entry => entry.status === 'pending')) return
    const more = current.filter(entry => entry.hasMore)
    if (!more.length) return
    for (const { source, page } of more) requestPage(source, page + 1)
    publish()
  }

  if (query) {
    for (const source of sources) requestPage(source, 1)
  }
  publish()
  return () => controller.abort()
}
