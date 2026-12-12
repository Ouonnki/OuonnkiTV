import type { ListResult } from '@ouonnki/cms-core'
import { describe, expect, it, vi } from 'vitest'
import { createListPager } from './listPager'

const { signal } = new AbortController()

function sourcePage(page: number, size: number, total: number): ListResult {
  const offset = (page - 1) * size
  return {
    success: true,
    items: Array.from({ length: Math.min(size, total - offset) }, (_, i) => ({
      vod_id: String(offset + i + 1),
      vod_name: '电影',
    })),
    pagination: { page, totalPages: Math.ceil(total / size), totalResults: total },
  }
}

describe('源浏览器跨页取片', () => {
  it.each([10, 12, 20, 24, 30, 48, 50])('每个源页 %i 部时连续翻页不重复或遗漏', async size => {
    const load = vi.fn(async (page: number) => sourcePage(page, size, 97))
    const read = createListPager(load, 24)
    const ids = []
    for (let page = 1; page <= 5; page++) {
      const { items, pagination } = await read(page, signal)
      expect(pagination).toEqual({ page, totalPages: 5, totalResults: 97 })
      expect(items).toHaveLength(page === 5 ? 1 : 24)
      ids.push(...items.map(item => Number(item.vod_id)))
    }
    expect(ids).toEqual(Array.from({ length: 97 }, (_, i) => i + 1))
    expect(load).toHaveBeenCalledTimes(Math.ceil(97 / size))
  })

  it('直接跳到第 100 页只探测首个源页和所需区间，回翻时复用缓存', async () => {
    const load = vi.fn(async (page: number) => sourcePage(page, 20, 2400))
    const read = createListPager(load, 24)
    const result = await read(100, signal)
    expect(result.items[0].vod_id).toBe('2377')
    expect(result.items.at(-1)?.vod_id).toBe('2400')
    expect(load.mock.calls.map(([p]) => p)).toEqual([1, 119, 120])
    await read(99, signal)
    await read(100, signal)
    expect(load.mock.calls.map(([p]) => p)).toEqual([1, 119, 120, 118])
    expect((await read(101, signal)).items).toHaveLength(0)
    expect(load).toHaveBeenCalledTimes(4)
  })

  it('只重试失败的源页，不把部分成功误判为末页', async () => {
    const load = vi
      .fn(async (page: number) => sourcePage(page, 20, 40))
      .mockResolvedValueOnce(sourcePage(1, 20, 40))
      .mockResolvedValueOnce({ success: false, items: [], error: '超时' })
    const read = createListPager(load, 24)
    expect(await read(1, signal)).toMatchObject({ success: false, error: '超时' })
    expect((await read(1, signal)).items).toHaveLength(24)
    expect(load.mock.calls.map(([p]) => p)).toEqual([1, 2, 2])
  })

  it('源未提供分页信息时用末页实际条数结束', async () => {
    const read = createListPager(
      async page => ({
        ...sourcePage(page, 20, 39),
        pagination: undefined,
      }),
      24,
    )
    expect((await read(1, signal)).pagination?.totalPages).toBe(2)
    const last = await read(2, signal)
    expect(last.items).toHaveLength(15)
    expect(last.pagination?.totalPages).toBe(2)
  })

  it('过滤无效记录后仍按源的原始分页定位', async () => {
    const read = createListPager(async page => {
      const result = sourcePage(page, 20, 40)
      result.rawCount = result.items.length
      if (page === 1) result.items.shift()
      return result
    }, 24)
    expect((await read(1, signal)).items.at(-1)?.vod_id).toBe('24')
    expect((await read(2, signal)).items[0].vod_id).toBe('25')
  })

  it('仅有总页数时确认尾页长度，回翻不多出空页', async () => {
    const load = vi.fn(async (page: number) => ({
      ...sourcePage(page, 20, 44),
      pagination: { page, totalPages: 3, totalResults: 0 },
    }))
    const read = createListPager(load, 24)
    expect((await read(1, signal)).pagination?.totalPages).toBe(2)
    expect((await read(2, signal)).items).toHaveLength(20)
    expect((await read(1, signal)).pagination?.totalPages).toBe(2)
    expect(load).toHaveBeenCalledTimes(3)
  })

  it('源给出的页数偏小时仍能按实际页长取到最后一部', async () => {
    const read = createListPager(
      async page => ({
        ...sourcePage(page, 20, 53),
        pagination: { page, totalPages: 2, totalResults: 53 },
      }),
      24,
    )
    expect((await read(3, signal)).items.map(item => item.vod_id)).toEqual([
      '49',
      '50',
      '51',
      '52',
      '53',
    ])
  })

  it('忽略 pg 的源仅展示实际可用的第一页', async () => {
    const load = vi.fn(async () => ({ ...sourcePage(1, 10, 10), pagination: undefined }))
    const result = await createListPager(load, 24)(1, signal)
    expect(result.items).toHaveLength(10)
    expect(result.pagination?.totalPages).toBe(1)
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('取消后不缓存迟到的数据，也不再请求后续源页', async () => {
    const controller = new AbortController()
    const load = vi.fn(async (page: number) => sourcePage(page, 20, 40))
    const read = createListPager(load, 24)
    const pending = read(1, controller.signal)
    controller.abort()
    await expect(pending).rejects.toThrow()
    await read(1, signal)
    expect(load.mock.calls.map(([p]) => p)).toEqual([1, 1, 2])
  })
})
