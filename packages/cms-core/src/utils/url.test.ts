import { describe, expect, it } from 'vitest'
import { DEFAULT_API_CONFIG } from '../types'
import { buildDetailUrl, buildListUrl, buildSearchUrl } from './url'

describe('单源目录 URL 构建', () => {
  it('首页调用仍请求无关键词的最新列表，后续页追加 pg', () => {
    expect(buildListUrl('https://source.example')).toBe(
      'https://source.example/api.php/provide/vod/?ac=videolist',
    )
    expect(buildListUrl('https://source.example/api.php/provide/vod/', 2)).toBe(
      'https://source.example/api.php/provide/vod?ac=videolist&pg=2',
    )
  })

  it('保留源查询参数与自定义路径，替换过期筛选并编码分类', () => {
    const url = buildListUrl(
      'https://source.example/api/provide/vod?key=a%2Bb&t=1&pg=4&wd=xx&ids=2',
      3,
      { path: '/api/provide/vod/?ac=detail&at=json&keyword=', categoryId: '7&pg=99' },
    )
    expect(url).toBe(
      'https://source.example/api/provide/vod?key=a%2Bb&ac=detail&at=json&t=7%26pg%3D99&pg=3',
    )
  })

  it('源地址只包含域名和参数时仍正确拼接自定义路径并保留鉴权参数', () => {
    expect(
      buildListUrl('https://source.example?token=abc', 1, {
        path: '/custom?ac=detail&wd=',
        categoriesOnly: true,
      }),
    ).toBe('https://source.example/custom?token=abc&ac=list')
  })
})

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
