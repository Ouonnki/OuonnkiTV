import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { stopSyncSession } from '@/shared/sync/syncClient'
import { useSyncStore } from '@/shared/sync/syncStore'

import { useAuthStore } from './authStore'

function mockFetch(handler: (url: string, init?: RequestInit) => { status: number; body: unknown }) {
  const calls: Array<{ method: string; url: string; body: unknown }> = []
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    calls.push({
      method: (init?.method ?? 'GET').toUpperCase(),
      url,
      body: init?.body ? JSON.parse(String(init.body)) : null,
    })
    const { status, body } = handler(url, init)
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })
  })
  return calls
}

describe('authStore', () => {
  beforeEach(() => {
    useSyncStore.getState().setBootInfo({ configured: true })
    useAuthStore.getState().logout()
  })

  afterEach(() => {
    stopSyncSession()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('client login validates against OKI_ACCESS_PASSWORD without server call', async () => {
    vi.stubEnv('OKI_ACCESS_PASSWORD', 'clientpass')
    const fetchCalls = mockFetch(() => ({ status: 200, body: {} }))
    const result = await useAuthStore.getState().login('clientpass')
    expect(result).toBe(true)
    expect(useAuthStore.getState().sessionToken).not.toBeNull()
    expect(fetchCalls).toHaveLength(0)
  })

  it('client login always allows when no access password configured', async () => {
    mockFetch(() => ({ status: 200, body: {} }))
    const result = await useAuthStore.getState().login('anything')
    expect(result).toBe(true)
  })

  it('client login rejects wrong password', async () => {
    vi.stubEnv('OKI_ACCESS_PASSWORD', 'clientpass')
    mockFetch(() => ({ status: 200, body: {} }))
    const result = await useAuthStore.getState().login('wrong')
    expect(result).toBe(false)
    expect(useAuthStore.getState().sessionToken).toBeNull()
  })

  it('syncLogin calls POST /api/auth/login and starts sync session', async () => {
    const fetchCalls = mockFetch((url, init) => {
      if (url === '/api/auth/login') {
        return { status: 200, body: { user: { id: 'admin', role: 'admin' } } }
      }
      // startSyncSession 的 GET /api/sync
      if (url === '/api/sync' && !init?.method) {
        return { status: 200, body: { empty: true, schemaVersion: 1, revision: 0 } }
      }
      return { status: 404, body: { code: 'NOT_FOUND' } }
    })
    const result = await useAuthStore.getState().syncLogin('serverpass')
    expect(result).toBe(true)
    expect(fetchCalls[0]).toMatchObject({ method: 'POST', url: '/api/auth/login' })
    expect(fetchCalls[0].body).toEqual({ password: 'serverpass' })
  })

  it('syncLogin returns false on server rejection without enabling sync', async () => {
    mockFetch(() => ({ status: 401, body: { code: 'INVALID_CREDENTIALS' } }))
    const result = await useAuthStore.getState().syncLogin('wrong')
    expect(result).toBe(false)
    expect(useSyncStore.getState().enabled).toBe(false)
  })

  it('syncLogout calls POST /api/auth/logout and stops sync', async () => {
    const fetchCalls = mockFetch(() => ({ status: 200, body: { success: true } }))
    await useAuthStore.getState().syncLogout()
    expect(fetchCalls[0]).toMatchObject({ method: 'POST', url: '/api/auth/logout' })
    expect(useSyncStore.getState().enabled).toBe(false)
  })

  it('syncLogout stops sync even on network failure', async () => {
    globalThis.fetch = vi.fn(async () => {
      throw new TypeError('offline')
    })
    await expect(useAuthStore.getState().syncLogout()).resolves.toBeUndefined()
    expect(useSyncStore.getState().enabled).toBe(false)
  })
})
