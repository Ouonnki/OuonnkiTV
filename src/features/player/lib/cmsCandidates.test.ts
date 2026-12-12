import { describe, expect, it } from 'vitest'
import { getCmsPlaybackOptions } from './cmsCandidates'

const sources = ['a', 'b', 'c'].map(id => ({
  id, name: `源${id}`, url: `https://${id}.example`, isEnabled: id !== 'c', timeout: 1000, retry: 0,
}))
const current = { sourceCode: 'a', vodId: '1' }
const second = { sourceCode: 'b', vodId: '2' }

describe('CMS 播放候选', () => {
  it('仅使用已配置且启用的来源，重复来源不重复展示', () => {
    const state = {
      cmsCandidates: [current, { ...second, sourceName: '不可信名称' }, second, { sourceCode: 'c', vodId: '3' }],
    }
    const options = getCmsPlaybackOptions(state, sources, current)
    expect(options.map(o => [o.sourceCode, o.sourceName, o.bestVodId])).toEqual([
      ['a', '源a', '1'], ['b', '源b', '2'],
    ])
  })

  it('普通单源链接、无关作品或损坏的候选不参与切源', () => {
    for (const state of [null, {}, { cmsCandidates: [null, second, { ...current, vodId: 'wrong' }] }]) {
      expect(getCmsPlaybackOptions(state, sources, current)).toEqual([])
    }
  })
})
