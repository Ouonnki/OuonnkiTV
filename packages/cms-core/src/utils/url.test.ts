import { describe, expect, it } from 'vitest'
import { DEFAULT_API_CONFIG } from '../types'
import { buildDetailUrl, buildSearchUrl } from './url'

describe('视频源 API URL 构建', () => {
  it('自定义搜索路径修复源地址已含路径时的双重拼接', () => {
    const url = buildSearchUrl('https://xxx.xxx/api/provide/vod', 'xx', 1, DEFAULT_API_CONFIG, {
      search: {
        path: '/api/provide/vod/?ac=videolist&wd=',
      },
    })

    expect(url).toBe('https://xxx.xxx/api/provide/vod?ac=videolist&wd=xx')
  })

  it('未提供自定义路径时保持默认拼接行为', () => {
    expect(buildSearchUrl('https://source.example.com', 'xx')).toBe(
      'https://source.example.com/api.php/provide/vod/?ac=videolist&wd=xx',
    )
  })

  it.each([
    'https://source.example.com/api.php/provide/vod',
    'https://source.example.com/api.php/provide/vod/',
  ])('旧源地址已含默认路径时只追加参数: %s', baseUrl => {
    expect(buildSearchUrl(baseUrl, 'xx')).toBe(
      'https://source.example.com/api.php/provide/vod?ac=videolist&wd=xx',
    )
  })

  it('自定义详情路径完全替代默认路径', () => {
    const url = buildDetailUrl('https://xxx.xxx/api/provide/vod', '42', DEFAULT_API_CONFIG, {
      path: '/api/provide/vod/?ac=detail&ids=',
    })

    expect(url).toBe('https://xxx.xxx/api/provide/vod?ac=detail&ids=42')
  })

  it('源地址已有查询参数时使用 & 追加自定义路径参数', () => {
    const url = buildSearchUrl(
      'https://xxx.xxx/api/provide/vod?foo=bar',
      'xx',
      2,
      DEFAULT_API_CONFIG,
      {
        search: {
          path: '/api/provide/vod/?ac=videolist&wd=',
        },
      },
    )

    expect(url).toBe('https://xxx.xxx/api/provide/vod?foo=bar&ac=videolist&wd=xx&pg=2')
  })

  it('自定义路径与默认路径不同时不会混入默认路径', () => {
    const url = buildSearchUrl('https://media.example.com', 'xx', 1, DEFAULT_API_CONFIG, {
      search: {
        path: '/custom/search?wd=',
      },
    })

    expect(url).toBe('https://media.example.com/custom/search?wd=xx')
    expect(url).not.toContain('/api.php/provide/vod')
  })
})
