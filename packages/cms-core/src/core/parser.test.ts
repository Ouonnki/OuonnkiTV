import { describe, expect, it } from 'vitest'
import { parsePlayUrl } from './parser'

describe('parsePlayUrl', () => {
  it('移除中间坏地址时保留后续集的原始名称和地址', () => {
    const first = 'https://video.test/1.m3u8'
    const third = 'https://video.test/3.m3u8?sig=$abc'
    expect(parsePlayUrl(`01$${first}#02$invalid#03$${third}`)).toEqual({
      names: ['01', '03'],
      urls: [first, third],
    })
  })

  it('缺少名称时使用原始位置，忽略缺失或无效的 HTTP 地址', () => {
    expect(parsePlayUrl('片花$https://#02$ftp://video.test/2# $ https://video.test/3 #04')).toEqual({
      names: ['第3集'],
      urls: ['https://video.test/3'],
    })
    expect(parsePlayUrl('01$#02$bad')).toEqual({ names: [], urls: [] })
  })

  it('保留优先选择 m3u8 线路与缺省选择末条线路的行为', () => {
    const lines = '正片$https://video.test/1$$$国语$https://video.test/2'
    expect(parsePlayUrl(lines, 'm3u8$$$other').names).toEqual(['正片'])
    expect(parsePlayUrl(lines).names).toEqual(['国语'])
  })
})
