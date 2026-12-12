import type { VideoSource } from '@ouonnki/cms-core'

// 3、4、6、8 列都能排满，调整窗口宽度不改变当前页的影片。
export const BROWSE_PAGE_SIZE = 24
export const MAX_BROWSE_PAGE = Math.floor(Number.MAX_SAFE_INTEGER / BROWSE_PAGE_SIZE)

export function resolveBrowseSelection(videoAPIs: VideoSource[], params: URLSearchParams) {
  const sources = videoAPIs.filter(source => source.isEnabled)
  const selected = sources.find(source => source.id === params.get('source'))
  // 分类只在原源内有效。失效链接不能把筛选条件带到另一个源。
  const rawPage = params.get('page') ?? ''
  const page = Number(rawPage)
  return {
    sources,
    source: selected ?? sources[0],
    categoryId: selected ? params.get('category') || undefined : undefined,
    page: selected && /^[1-9]\d*$/.test(rawPage) && page <= MAX_BROWSE_PAGE ? page : 1,
  }
}
