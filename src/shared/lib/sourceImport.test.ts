import { expect, it } from 'vitest'
import { buildDetailUrl, buildSearchUrl } from '@ouonnki/cms-core'
import { previewSourceImport } from './sourceImport'

const original = {
  id: '首选',
  name: '示例',
  url: 'https://a.example',
  detailUrl: 'https://d.example',
  apiConfig: { search: { path: '/custom?wd=' }, detail: { path: '/detail?id=' } },
  isEnabled: false,
  retry: 0,
  timeout: 900,
}

it('标准对象和数组保留标识、独立详情地址、启用状态、超时与自定义路径', () => {
  for (const value of [original, [original]]) {
    expect(previewSourceImport(value, []).sources).toEqual([original])
  }
  const [source] = previewSourceImport(
    {
      name: '独立路径',
      url: original.url,
      searchPath: '/query?title=',
      detailPath: '/item?id=',
    },
    [],
  ).sources
  expect(source.apiConfig).toEqual({
    search: { path: '/query?title=' },
    detail: { path: '/item?id=' },
  })
})

it('api_site 保留键，网页详情根地址不用于 API 请求，独立采集端点仍可用', () => {
  const api = 'https://a.example/api.php/provide/vod'
  const detail = 'https://other.example/api/provide/vod'
  const { sources, rows } = previewSourceImport(
    {
      api_site: {
        origin: { name: '甲源', api, detail: 'https://website.example' },
        other: { name: '乙源', api, detail },
      },
    },
    [],
  )
  expect(sources[0]).toMatchObject({ id: 'origin', name: '甲源', url: api, detailUrl: api })
  expect(rows[0].note).toContain('已忽略网页详情地址')
  expect(sources[1].detailUrl).toBe(detail)
  expect(buildDetailUrl(detail, '17', undefined, sources[1].apiConfig?.detail)).toBe(
    'https://other.example/api/provide/vod?ac=videolist&ids=17',
  )
})

it('sites 保留非标准 JSON 端点及其查询参数，跳过不支持的扩展和媒体列表', () => {
  const { sources, rows } = previewSourceImport(
    {
      sites: [
        { key: 'custom', name: '甲', type: 1, api: 'https://a.example/content/list?locale=zh' },
        { key: 'plugin', name: '乙', type: 3, api: 'csp_Example' },
        { key: 'live', name: '丙', api: 'https://a.example/channels.m3u' },
        { key: 'xml', name: '丁', type: 0, api: 'https://a.example/content' },
      ],
    },
    [],
  )
  expect(rows.map(row => row.status)).toEqual([
    'valid',
    'unsupported',
    'unsupported',
    'unsupported',
  ])
  expect(sources).toHaveLength(1)
  expect(sources[0].id).toBe('custom')
  const url = buildSearchUrl(sources[0].url, 'example', 1, undefined, sources[0].apiConfig)
  expect(url).toBe('https://a.example/content/list?locale=zh&ac=videolist&wd=example')
})

it('预览同时识别库内和文件内的重复、缺失、保留标识及不合法输入', () => {
  const existing = [original]
  const { rows, sources } = previewSourceImport(
    [
      { id: '首选', name: '其他', url: 'https://other.example' },
      { name: '示例', url: 'https://a.example/' },
      { name: '导入', url: 'https://new.example' },
      { name: '导入', url: 'https://new.example' },
      { name: '缺失' },
      { url: original.url },
      null,
      { name: '错误路径', url: original.url, searchPath: 'broken' },
      { name: '保留标识', url: original.url, id: 'sub:abc:0' },
      { name: '非 HTTP', url: 'data:text/plain,example' },
    ],
    existing,
  )
  expect(rows.map(row => row.status)).toEqual([
    'duplicate',
    'duplicate',
    'valid',
    'duplicate',
    'missing',
    'missing',
    'unsupported',
    'unsupported',
    'unsupported',
    'unsupported',
  ])
  expect(sources).toHaveLength(1)
  expect(sources[0]).toMatchObject({ id: '', name: '导入', isEnabled: true })
  expect(existing).toEqual([original])
})
