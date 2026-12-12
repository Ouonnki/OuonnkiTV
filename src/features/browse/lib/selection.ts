import type { VideoSource } from '@ouonnki/cms-core'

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
    page: selected && /^[1-9]\d*$/.test(rawPage) && Number.isSafeInteger(page) ? page : 1,
  }
}
