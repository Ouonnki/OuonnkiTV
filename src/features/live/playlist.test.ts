import { expect, it } from 'vitest'
import { parseChannels, parseGuide, parseTime, schedule, webUrl } from './playlist'

const example = `#EXTM3U
#EXTINF:-1 tvg-id="one" group-title="资讯,综合",第一台
./one.m3u8
#EXTINF:-1 tvg-name='第二台',
#EXTGRP:体育
https://tv.example/play.mp4`

it('支持引号、逗号、相对地址和 EXTGRP，频道在列表重排后保持身份', () => {
  const { channels } = parseChannels(example, 'https://tv.example/path/list.m3u')
  expect(channels).toMatchObject([
    { name: '第一台', guideId: 'one', group: '资讯,综合', url: 'https://tv.example/path/one.m3u8' },
    { name: '第二台', guideId: '', group: '体育', url: 'https://tv.example/play.mp4' },
  ])
  const { channels: reordered, skipped } = parseChannels(
    `#EXTINF:-1,其他
https://tv.example/other
${example}
${example}`,
    'https://tv.example/path/list.m3u',
  )
  expect(reordered[1].id).toBe(channels[0].id)
  expect(skipped).toBe(2)
})

it('只收 HTTP(S) 频道，不允许凭据，单一路流清单不能误作频道列表', () => {
  for (const value of [
    'javascript:alert(1)',
    'file:///file',
    'ftp://invalid',
    '/relative',
    'https://x:y@tv.example',
  ]) {
    expect(webUrl(value)).toBe('')
  }
  expect(() =>
    parseChannels('#EXTM3U\n#EXT-X-TARGETDURATION:10\n#EXTINF:10,s\nhttps://tv.example/1.ts'),
  ).toThrow('媒体清单')
  expect(() => parseChannels('#EXTINF:0,失效\nunsupported')).toThrow('未找到')
})

it('解析 XMLTV 时区和非法日期，缺时区按 UTC，播期交界不重复显示', () => {
  expect(parseTime('20260101230000 +0800')).toBe(Date.UTC(2026, 0, 1, 15))
  expect(parseTime('202601012300 -0230')).toBe(Date.UTC(2026, 0, 2, 1, 30))
  expect(parseTime('202601012300')).toBe(Date.UTC(2026, 0, 1, 23))
  expect(parseTime('20260230230000 +0800')).toBeUndefined()
  const { channels } = parseChannels(example, 'https://tv.example/path/list.m3u')
  const guide = parseGuide(
    `<tv>
    <channel id="sport"><display-name>第二台</display-name></channel>
    <programme start="20260101010000" stop="20260101020000" channel="one"><title>新闻</title></programme>
    <programme start="20260101000000" channel="one"><title>早间</title></programme>
    <programme start="20260101000000" stop="20260101030000" channel="sport"><title>体育</title></programme>
    <programme start="20260101000000" stop="20260101030000" channel="unused"><title>其他</title></programme>
  </tv>`,
    channels,
  )
  const programs = guide[channels[0].id]
  expect(schedule(programs, Date.UTC(2026, 0, 1, 0, 30)).current?.title).toBe('早间')
  expect(schedule(programs, Date.UTC(2026, 0, 1, 1)).current?.title).toBe('新闻')
  expect(schedule(programs, Date.UTC(2026, 0, 1, 2)).current).toBeUndefined()
  expect(
    schedule(programs, Date.UTC(2026, 0, 1, 0, 30)).upcoming.map(entry => entry.title),
  ).toEqual(['新闻'])
  expect(guide[channels[1].id][0].title).toBe('体育')
  expect(Object.keys(guide)).toHaveLength(2)
})

it('无匹配或错误的节目单会阻止覆盖', () => {
  expect(() => parseGuide('<tv/>', [])).toThrow('没有匹配频道')
  expect(() => parseGuide('<tv><broken></tv>', [])).toThrow('无法读取')
  expect(() => parseGuide('<!ENTITY example "demo"><tv/>', [])).toThrow('实体')
})
