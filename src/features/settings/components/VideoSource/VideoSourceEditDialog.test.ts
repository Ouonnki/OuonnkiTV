import { act, createElement as h } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { VideoApi } from '@/shared/types'
import { useApiStore } from '@/shared/store/apiStore'
import VideoSourceEditDialog from './VideoSourceEditDialog'

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

let container: HTMLDivElement
let root: Root

function render(source: VideoApi) {
  act(() =>
    root.render(
      h(VideoSourceEditDialog, {
        source,
        open: true,
        onOpenChange: vi.fn(),
      }),
    ),
  )
}

function findButton(text: string) {
  const button = [...document.querySelectorAll('button')].find(
    item => item.textContent?.trim() === text,
  )
  expect(button, `Expected button: ${text}`).toBeDefined()
  return button!
}

function setInputValue(id: string, value: string) {
  const input = document.getElementById(id) as HTMLInputElement | null
  expect(input, `Expected input: ${id}`).not.toBeNull()
  const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  expect(valueSetter).toBeDefined()

  act(() => {
    valueSetter!.call(input, value)
    input!.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function submitForm() {
  await act(async () => {
    const form = document.getElementById('video-source-form') as HTMLFormElement
    form.requestSubmit()
    for (let index = 0; index < 10; index++) {
      await new Promise(resolve => setTimeout(resolve, 0))
    }
  })
}

function createSource(overrides: Partial<VideoApi> = {}): VideoApi {
  return {
    id: 'source-e2e',
    name: '测试源',
    url: 'https://example.com/api',
    timeout: 3000,
    retry: 3,
    isEnabled: true,
    updatedAt: new Date(),
    ...overrides,
  }
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
    },
  )
  useApiStore.setState({ videoAPIs: [] })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  useApiStore.setState({ videoAPIs: [] })
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('VideoSourceEditDialog 自定义 API 路径', () => {
  it('在高级选项中渲染路径字段并提交为 apiConfig', async () => {
    render(createSource())
    expect(document.getElementById('searchPath')).toBeNull()

    act(() => findButton('高级选项').click())
    expect(document.getElementById('searchPath')).not.toBeNull()
    expect(document.getElementById('detailPath')).not.toBeNull()

    setInputValue('searchPath', '/api/provide/vod/?ac=videolist&wd=')
    setInputValue('detailPath', '/api/provide/vod/?ac=detail&ids=')
    await submitForm()

    expect(useApiStore.getState().videoAPIs[0].apiConfig).toEqual({
      search: { path: '/api/provide/vod/?ac=videolist&wd=' },
      detail: { path: '/api/provide/vod/?ac=detail&ids=' },
    })
  })

  it('清空已有路径时不保留 apiConfig 字段', async () => {
    render(
      createSource({
        apiConfig: {
          search: { path: '/api/provide/vod/?ac=videolist&wd=' },
          detail: { path: '/api/provide/vod/?ac=detail&ids=' },
        },
      }),
    )
    act(() => findButton('高级选项').click())

    expect((document.getElementById('searchPath') as HTMLInputElement).value).toBe(
      '/api/provide/vod/?ac=videolist&wd=',
    )
    expect((document.getElementById('detailPath') as HTMLInputElement).value).toBe(
      '/api/provide/vod/?ac=detail&ids=',
    )

    setInputValue('searchPath', '')
    setInputValue('detailPath', '')
    await submitForm()

    expect(useApiStore.getState().videoAPIs[0].apiConfig).toBeUndefined()
  })
})
