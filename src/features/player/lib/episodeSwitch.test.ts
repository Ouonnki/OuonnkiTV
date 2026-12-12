import { describe, expect, it } from 'vitest'
import type { DetailResult } from '@ouonnki/cms-core'
import { detailSeason, episodeNames, resolveEpisodeSwitch, resolveHistoryEpisode, sameEpisodeLabel } from './episodeSwitch'

function detail(labels: string[], title = '测试剧 第一季'): DetailResult {
  return {
    success: true,
    episodes: labels.map((_, i) => `https://media.example/${i}`),
    videoInfo: { title, episodes_names: labels },
  }
}

describe('换源确认', () => {
  const original = detail(['第01集', '第02集', '第03集'])

  it('分集变动后按历史名称恢复，缺集和歧义时须重选', () => {
    expect(resolveHistoryEpisode(['01', '03'], 2, '第3集')).toBe(1)
    expect(resolveHistoryEpisode(['01', '03'], 1, '第2集')).toBe(-1)
    expect(resolveHistoryEpisode(['01', '03', 'EP03'], 0, '第三集')).toBe(-1)
    expect(resolveHistoryEpisode(['01', '03'], 1)).toBe(1)
  })

  it('跨季手动选集时采用用户确认的实际季数', () => {
    expect(detailSeason(detail(['第2集'], '测试剧 第2季'), 0)).toBe(2)
    expect(detailSeason(detail(['S03E04'], '测试剧 全季'), 0)).toBe(3)
  })

  it('按集号找到实际地址，不把预告当成正片', () => {
    const target = detail(['第1集预告', 'EP1', 'EP2', 'EP3'])
    expect(resolveEpisodeSwitch(original, target, 2, 1, false)).toEqual({ index: 3 })
  })

  it.each([
    ['倒序', ['03', '02', '01']],
    ['缺集', ['01', '03']],
    ['缺少目标集', ['01']],
    ['缺少开头', ['02', '03']],
    ['缺少后续集', ['01', '02']],
    ['集号不唯一', ['01', '02', '02']],
    ['无法判断', ['上', '下']],
    ['分集季数冲突', ['S02E01', 'S02E02']],
  ])('%s 时交给用户选择', (_, labels) => {
    expect(resolveEpisodeSwitch(original, detail(labels), 1, 1, false)).toHaveProperty('reason')
  })

  it.each(['第2季', '第二季', 'S02'])('详情为 %s 时不能沿用第一季进度', title => {
    expect(resolveEpisodeSwitch(original, detail(['01', '02'], title), 1, 1, false)).toHaveProperty('reason')
  })

  it('在实际分集、候选季提示和历史上保守判断', () => {
    expect(resolveEpisodeSwitch(original, original, 0, 1, false, [2])).toHaveProperty('reason')
    expect(sameEpisodeLabel('第02集', '第3集')).toBe(false)
    expect(sameEpisodeLabel('S01E02', 'S02E02')).toBe(false)
    expect(sameEpisodeLabel('第二集', 'EP02')).toBe(true)
    expect(episodeNames(detail(['01', '03']))).toEqual(['01', '03'])
  })

  it('单集电影保留原有的直接切换', () => {
    expect(resolveEpisodeSwitch(detail(['正片']), detail(['HD']), 0, null, true)).toEqual({ index: 0 })
  })
})
