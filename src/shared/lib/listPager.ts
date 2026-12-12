import type { ListResult, VideoItem } from '@ouonnki/cms-core'

type LoadPage = (page: number, signal: AbortSignal) => Promise<ListResult>

const recordCount = (result: ListResult) => result.rawCount ?? result.items.length

/** 每个源、分类单独创建。第一页用于定位，另保留最近几个源页供前后翻页复用。 */
export function createListPager(load: LoadPage, pageSize: number): LoadPage {
  const cache = new Map<number, ListResult>()
  let inferredTotal = 0

  const read = async (index: number, signal: AbortSignal) => {
    const result = cache.get(index) ?? (await load(index, signal))
    if (signal.aborted) throw signal.reason
    if (!result.success) return result
    cache.delete(index)
    cache.set(index, result)
    if (cache.size > 6) {
      const oldest = [...cache.keys()].find(key => key !== 1)
      if (oldest !== undefined) cache.delete(oldest)
    }
    return result
  }

  return async (page, signal) => {
    if (!Number.isSafeInteger(page * pageSize)) throw new RangeError('页码超出范围')
    const first = await read(1, signal)
    const sourceSize = recordCount(first)
    if (!first.success || !sourceSize) return first

    // 有些源返回的 limit 与实际页长不同。优先用总条数和观测到的页长定位。
    const total = first.pagination?.totalResults ?? 0
    const sourcePages = total ? Math.ceil(total / sourceSize) : (first.pagination?.totalPages ?? 0)
    const start = (page - 1) * pageSize
    const end = Math.min(start + pageSize, total || inferredTotal || Infinity)
    const from = Math.floor(start / sourceSize) + 1
    const to = Math.min(Math.ceil(end / sourceSize), sourcePages || Infinity)
    const items = new Map<string, VideoItem>()
    let categories = first.categories

    // 分别切片，不能让某个源页的无效记录影响后续源页的偏移。
    for (let index = from; index <= to; index++) {
      const part = index === 1 ? first : await read(index, signal)
      if (!part.success) return part
      if (!categories?.length) categories = part.categories

      // 不支持 pg 的源可能始终返回第一页，避免反复请求相同内容。
      if (
        index > 1 &&
        part.items.length === first.items.length &&
        part.items.every((item, i) => item.vod_id === first.items[i].vod_id)
      ) {
        inferredTotal = sourceSize
        break
      }

      const offset = (index - 1) * sourceSize
      const slice = part.items.slice(Math.max(0, start - offset), end - offset)
      for (const item of slice) items.set(item.vod_id, item)

      const count = recordCount(part)
      if (!total && (index === sourcePages || count < sourceSize)) {
        if (count || items.size) inferredTotal = offset + count
        break
      }
    }

    // 只有 pagecount 时不能假定末页是满的。若末页长度会影响展示页数，按需读一次。
    let totalPages = Math.ceil((total || inferredTotal) / pageSize)
    if (!totalPages && sourcePages) {
      const lastOffset = (sourcePages - 1) * sourceSize
      const maxPages = Math.ceil((lastOffset + sourceSize) / pageSize)
      if (Math.ceil((lastOffset + 1) / pageSize) === maxPages) {
        totalPages = maxPages
      } else {
        const last = await read(sourcePages, signal)
        if (last.success) {
          inferredTotal = lastOffset + recordCount(last)
          totalPages = Math.ceil(inferredTotal / pageSize)
        }
      }
    }

    return {
      success: true,
      items: [...items.values()],
      categories,
      pagination: { page, totalPages, totalResults: total || inferredTotal },
    }
  }
}
