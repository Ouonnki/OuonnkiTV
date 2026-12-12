import { describe, expect, it, vi } from 'vitest'
import { createCmsClient, createUrlPrefixProxyStrategy, type VideoSource } from '../index'

const source: VideoSource = {
  id: 'sub:s:1',
  name: '测试源',
  url: 'https://source.example',
  isEnabled: true,
}

describe('CMS 客户端目录', () => {
  it('按分类翻页，清理异常与重复条目，保留源标识和分页', async () => {
    const fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        class: [
          { type_id: 7, type_name: ' 电影 ' },
          { type_id: '7', type_name: '重复' },
          { type_id: 8 },
          null,
        ],
        list: [
          { vod_id: 42, vod_name: '影片', source_code: '错误源', vod_year: 2026 },
          { vod_id: '42', vod_name: '重复' },
          { vod_name: '缺少编号' },
          { vod_id: '../', vod_name: '详情接口不支持的编号' },
          { vod_id: 2, vod_name: {} },
          null,
        ],
        page: '2',
        pagecount: '3',
        total: '25',
      }),
    })
    const client = createCmsClient({
      requestAdapter: { fetch },
      proxyStrategy: createUrlPrefixProxyStrategy('/proxy?url='),
      defaultRetry: 0,
    })
    const { signal } = new AbortController()
    const result = await client.listVideos(
      { ...source, timeout: 5000, apiConfig: { search: { path: '/custom?ac=videolist&wd=' } } },
      2,
      { categoryId: '7', signal },
    )
    expect(fetch).toHaveBeenCalledWith(
      '/proxy?url=' + encodeURIComponent('https://source.example/custom?ac=videolist&t=7&pg=2'),
      expect.objectContaining({ timeout: 5000, retry: 0, signal }),
    )
    expect(result).toMatchObject({
      success: true,
      rawCount: 6,
      categories: [{ id: '7', name: '电影' }],
      items: [
        {
          vod_id: '42',
          vod_name: '影片',
          vod_year: '2026',
          source_code: source.id,
          source_name: source.name,
          api_url: source.url,
        },
      ],
      pagination: { page: 2, totalPages: 3, totalResults: 25 },
    })
  })

  it('无分类时首页仍只请求一次，调用方可按需请求分类', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ list: [], limit: '20', total: '42' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ class: [{ type_id: 'series', type_name: '剧集' }] }),
      })
    const client = createCmsClient({
      requestAdapter: { fetch },
      apiConfig: { search: { path: '/v1?wd=' } },
    })
    expect(await client.listVideos(source)).toMatchObject({
      success: true,
      categories: [],
      pagination: { page: 1, totalPages: 3, totalResults: 42 },
    })
    expect(fetch).toHaveBeenCalledTimes(1)
    const { signal } = new AbortController()
    expect(await client.listCategories(source, signal)).toEqual([{ id: 'series', name: '剧集' }])
    expect(fetch).toHaveBeenCalledWith(
      'https://source.example/v1?ac=list',
      expect.objectContaining({ signal }),
    )
  })

  it('忽略异常分页，无效列表与分类接口失败可分别处理', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ list: [], page: 0, pagecount: -1, total: '未知' }),
      })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ list: null }) })
      .mockResolvedValueOnce({ ok: false, status: 404 })
    const client = createCmsClient({ requestAdapter: { fetch } })
    expect((await client.listVideos(source, 4)).pagination).toEqual({
      page: 4,
      totalPages: 0,
      totalResults: 0,
    })
    expect(await client.listVideos(source)).toMatchObject({ success: false, items: [] })
    await expect(client.listCategories(source)).rejects.toThrow('404')
  })

  it('取消后丢弃在途响应，已取消的请求不再发出', async () => {
    const controller = new AbortController()
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ list: [] }) })
    const client = createCmsClient({ requestAdapter: { fetch } })
    const pending = client.listVideos(source, 1, { signal: controller.signal })
    controller.abort()
    expect((await pending).success).toBe(false)
    await expect(client.listCategories(source, controller.signal)).rejects.toThrow()
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
