import type { RequestAdapter, RequestConfig } from '../types'

/**
 * 默认Fetch请求适配器
 */
export function createFetchAdapter(): RequestAdapter {
  return {
    async fetch(url: string, config?: RequestConfig): Promise<Response> {
      const { timeout = 10000, retry = 3, headers, signal } = config || {}

      return fetchWithTimeout(url, { headers, signal }, timeout, retry)
    },
  }
}

/**
 * 带超时和重试的fetch实现
 */
async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeout: number,
  retry: number
): Promise<Response> {
  const originalSignal = options.signal
  if (originalSignal?.aborted) throw originalSignal.reason

  const controller = new AbortController()
  let timedOut = false
  const timeoutId = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeout)

  const cancel = () => controller.abort(originalSignal?.reason)
  // 收到响应头后调用方仍可取消正文读取，搜索层在读取完成后释放单次请求信号。
  originalSignal?.addEventListener('abort', cancel, { once: true })

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
    })
    clearTimeout(timeoutId)
    return response
  } catch (error) {
    clearTimeout(timeoutId)
    originalSignal?.removeEventListener('abort', cancel)
    if (originalSignal?.aborted) throw originalSignal.reason
    // 调用方主动取消（路由切换等）直接放行，不重试、不打日志。
    if (!timedOut && (error as Error).name === 'AbortError') throw error
    if (retry > 0) {
      if (timedOut) console.warn(`请求超时，正在重试 (剩余${retry}次)`)
      else console.warn(`请求失败，正在重试 (剩余${retry}次):`, error)
      return fetchWithTimeout(url, options, timeout, retry - 1)
    }

    // 各浏览器的 fetch 对 abort(reason) 的异常类型不同，统一给调用方返回超时。
    if (timedOut) throw new DOMException('request timeout', 'TimeoutError')
    throw error
  }
}
