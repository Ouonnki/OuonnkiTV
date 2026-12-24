import { describe, expect, it } from 'vitest'
import type { VideoItem } from '@ouonnki/cms-core'
import { defaultFilters, directResults } from './directResults'

function item(source: string, overrides: Partial<VideoItem> = {}): VideoItem {
  return {
    source_code: source,
    source_name: `来源${source}`,
    vod_id: `id-${source}`,
    vod_name: '追 光',
    vod_year: '2026',
    type_name: '电影',
    api_url: 'https://example.invalid/secret',
    ...overrides,
  }
}

describe('同片聚合', () => {
  it('首条立即可用，迟到的同片来源不会改变主卡顺序，跨页重复项只计一次', () => {
    const original = item('a')
    const first = directResults([original])
    const others = [item('b', { vod_year: '2000' }), item('c', { vod_name: '追光' }), original]
    const next = directResults([original, ...others])
    expect(first.cards[0].item.source_code).toBe('a')
    expect(first.cards[0].state).toBeUndefined()
    expect(next.cards).toHaveLength(2)
    expect(next.cards[0].key).toBe(first.cards[0].key)
    expect(next.cards[0].state).toEqual({
      cmsMovie: true,
      cmsCandidates: [
        { sourceCode: 'a', vodId: 'id-a' },
        { sourceCode: 'c', vodId: 'id-c' },
      ],
    })
    expect(next.years).toEqual(['2026', '2000'])
  })

  it('同一作品的卡片标识不随来源并发返回顺序变化', () => {
    const aFirst = directResults([item('a'), item('b')])
    const bFirst = directResults([item('b'), item('a')])
    expect(aFirst.cards[0].key).toBe(bFirst.cards[0].key)
    expect(aFirst.cards[0].item.source_code).toBe('a')
    expect(bFirst.cards[0].item.source_code).toBe('b')
  })

  it('同季可以聚合，季数冲突、未标季、年份和类型不明、非正片不合并', () => {
    const series = { type_name: '电视剧' }
    const main = item('a', { ...series, vod_name: '追光 第二季' })
    const rows = [
      main,
      item('b', { ...series, vod_name: '追光 S02' }),
      item('c', { ...series, vod_name: '追光 第一季' }),
      item('d', { ...series, vod_name: '追光 第二季', vod_remarks: '第一季' }),
      item('e', series),
      item('f', series),
      item('g', { vod_year: undefined }),
      item('h', { vod_year: '' }),
      item('i', { type_name: undefined }),
      item('j', { type_name: undefined }),
      item('k', { vod_remarks: '预告' }),
      item('l', { vod_remarks: '预告' }),
      item('m'),
    ]
    const { cards } = directResults(rows)
    expect(cards).toHaveLength(rows.length - 1)
    expect(cards[0].state?.cmsMovie).toBe(false)
    expect(cards[0].items.map(entry => entry.source_code)).toEqual(['a', 'b'])
    expect(cards.slice(1).every(entry => entry.items.length === 1)).toBe(true)
  })

  it('来源和年份组合筛选保留同片候选，平铺模式仅打开单源', () => {
    const items = [item('a'), item('b'), item('c', { vod_year: '2024' })]
    const filtered = directResults(items, { grouped: true, source: 'b', year: '2026' })
    expect(filtered.cards).toHaveLength(1)
    expect(filtered.cards[0].item.source_code).toBe('b')
    expect(filtered.cards[0].state?.cmsCandidates).toHaveLength(2)
    expect(filtered.sources.size).toBe(3)
    expect(filtered.years).toHaveLength(2)
    expect(directResults(items, { grouped: true, source: 'b', year: '2024' }).cards).toHaveLength(0)
    const flat = directResults(items, { ...defaultFilters, grouped: false })
    expect(flat.cards).toHaveLength(3)
    expect(flat.cards.every(entry => !entry.state)).toBe(true)
  })

  it('同源不同影片编号保留独立条目，数字编号在导航前转成字符串', () => {
    const items = [
      item('a'),
      item('a', { vod_id: 'other' }),
      item('b', { vod_id: 9 as unknown as string }),
    ]
    const { cards } = directResults(items)
    expect(cards).toHaveLength(2)
    expect(cards[1].item.vod_id).toBe('other')
    expect(cards[0].state?.cmsCandidates[1]).toEqual({ sourceCode: 'b', vodId: '9' })
  })
})
