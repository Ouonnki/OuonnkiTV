/**
 * 播放地址解析结果
 */
export interface ParsedEpisodes {
  /** 播放地址列表 */
  urls: string[]
  /** 集数名称列表 */
  names: string[]
}

/**
 * 解析播放URL字符串
 * @param vodPlayUrl CMS返回的vod_play_url字符串
 * @param vodPlayFrom CMS返回的vod_play_from字符串
 */
export function parsePlayUrl(vodPlayUrl: string, vodPlayFrom?: string): ParsedEpisodes {
  if (!vodPlayUrl) {
    return { urls: [], names: [] }
  }

  const playSources = vodPlayUrl.split('$$$')
  const playFroms = (vodPlayFrom || '').split('$$$')

  if (playSources.length === 0) {
    return { urls: [], names: [] }
  }

  // 优先选择包含 m3u8 的源
  let sourceIndex = playFroms.findIndex(from => from.toLowerCase().includes('m3u8'))

  // 如果没找到，默认使用最后一个
  if (sourceIndex === -1) {
    sourceIndex = playSources.length - 1
  }

  // 确保索引在有效范围内
  if (sourceIndex >= playSources.length) {
    sourceIndex = playSources.length - 1
  }

  const result: ParsedEpisodes = { urls: [], names: [] }
  // 同时保留集名和地址。缺少集名时沿用源内位置，避免过滤后给后续集重新编号。
  for (const [index, entry] of playSources[sourceIndex].split('#').entries()) {
    const separator = entry.indexOf('$')
    if (separator < 0) continue
    const url = entry.slice(separator + 1).trim()
    if (!/^https?:\/\//i.test(url)) continue
    try {
      new URL(url)
    } catch {
      continue
    }
    result.names.push(entry.slice(0, separator).trim() || `第${index + 1}集`)
    result.urls.push(url)
  }
  return result
}

/**
 * 从视频内容中提取M3U8链接
 * @param vodContent 视频内容字符串
 * @param pattern M3U8匹配正则
 */
export function extractM3u8FromContent(
  vodContent: string,
  pattern: RegExp = /\$https?:\/\/[^"'\s]+?\.m3u8/g,
): string[] {
  if (!vodContent) {
    return []
  }

  const matches = vodContent.match(pattern) || []
  return matches.map(link => link.replace(/^\$/, ''))
}
