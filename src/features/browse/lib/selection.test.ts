import { describe, expect, it } from 'vitest'
import { buildBrowsePath } from '@/shared/lib/routes'
import { resolveBrowseSelection } from './selection'

const source = { id: 'sub:1:a&b', name: '源甲', url: 'https://example.org', isEnabled: true }
const disabled = { ...source, id: 'disabled', isEnabled: false }

describe('源浏览器地址', () => {
  it('保留订阅源、分类和页码，但不携带源地址', () => {
    const url = new URL(buildBrowsePath(source.id, '电影 & TV', 12), 'https://example.com')
    expect(url.pathname).toBe('/browse')
    expect(url.searchParams.size).toBe(3)
    expect(resolveBrowseSelection([disabled, source], url.searchParams)).toEqual({
      sources: [source],
      source,
      categoryId: '电影 & TV',
      page: 12,
    })
  })

  it.each(['disabled', 'removed', 'https://unknown.example'])('忽略不可用源 %s 及其筛选', id => {
    const params = new URLSearchParams({ source: id, category: '7', page: '2' })
    expect(resolveBrowseSelection([disabled, source], params)).toEqual({
      sources: [source],
      source,
      categoryId: undefined,
      page: 1,
    })
    expect(resolveBrowseSelection([disabled], params).source).toBeUndefined()
  })

  it.each(['0', '-1', '3.5', '1e3', '9007199254740991', '9007199254740992'])(
    '拒绝非法页码 %s',
    page => {
      const params = new URLSearchParams({ source: source.id, page })
      expect(resolveBrowseSelection([source], params).page).toBe(1)
    },
  )
})
