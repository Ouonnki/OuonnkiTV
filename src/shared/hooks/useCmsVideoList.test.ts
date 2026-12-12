import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { RequestAdapter, VideoSource } from '@ouonnki/cms-core'
import { destroyCmsClient, useCmsVideoList } from './useCmsCore'

const sourceA = { id: 'a', name: '甲', url: 'https://a.example', isEnabled: true }
const sourceB = { id: 'b', name: '乙', url: 'https://b.example', isEnabled: true }
const fetch = vi.fn<RequestAdapter['fetch']>()
const config = { requestAdapter: { fetch } }
let container: HTMLDivElement
let root: Root

function List({ source, page }: { source: VideoSource; page: number }) {
  const { categories, items } = useCmsVideoList(source, { page, includeCategories: true, config })
  return [categories[0]?.name, items[0]?.vod_name].join('/')
}

function show(source: VideoSource, page = 1) {
  return act(async () => root.render(createElement(List, { source, page })))
}

function response(name: string, category?: string) {
  return new Response(
    JSON.stringify({
      class: category ? [{ type_id: 1, type_name: category }] : [],
      list: [{ vod_id: 42, vod_name: name }],
    }),
  )
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  container = document.createElement('div')
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  destroyCmsClient()
  vi.unstubAllGlobals()
})

it('切换源时取消未完成的分类请求，迟到的响应不会污染新源', async () => {
  let finish!: (value: Response) => void
  const pending = new Promise<Response>(resolve => {
    finish = resolve
  })
  fetch
    .mockResolvedValueOnce(response('甲片'))
    .mockReturnValueOnce(pending)
    .mockResolvedValueOnce(response('乙片', '乙类'))

  await show(sourceA)
  expect(container.textContent).toBe('/甲片')
  const signal = fetch.mock.calls[1][1]?.signal
  await show(sourceB)
  expect(signal?.aborted).toBe(true)
  await act(async () => finish(response('甲片', '甲类')))
  expect(container.textContent).toBe('乙类/乙片')
})

it('分类接口失败不阻塞翻页，后续页带回的分类可以恢复并保留', async () => {
  fetch
    .mockResolvedValueOnce(response('第一页'))
    .mockRejectedValueOnce(new Error('分类不可用'))
    .mockResolvedValueOnce(response('第二页', '电影'))
    .mockResolvedValueOnce(response('第三页'))
  await show(sourceA)
  expect(container.textContent).toBe('/第一页')
  await show(sourceA, 2)
  expect(container.textContent).toBe('电影/第二页')
  await show(sourceA, 3)
  expect(container.textContent).toBe('电影/第三页')
  expect(fetch).toHaveBeenCalledTimes(4)
})
