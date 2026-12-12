import { useEffect, type ReactNode } from 'react'
import { ACCOUNT_POINTER, reloadAccount } from '@/shared/lib/household'
import { useAuthStore } from '@/shared/store/authStore'
import { stopSyncSession } from '@/shared/sync/syncClient'
import { useSyncStore } from '@/shared/sync/syncStore'
import { Button } from './ui/button'

export function AccountBoundary({ children }: { children: ReactNode }) {
  const access = useSyncStore(state => state.access)
  const syncLogout = useAuthStore(state => state.syncLogout)
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key !== ACCOUNT_POINTER || event.oldValue === event.newValue) return
      stopSyncSession()
      reloadAccount()
    }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [])
  if (access === 'ready') return children
  return (
    <div className="bg-background text-foreground flex min-h-screen flex-col items-center justify-center gap-4 p-6">
      {access === 'verifying' ? <p role="status">正在确认账号…</p> : (
        <>
          <p role="alert">暂时无法确认账号，请联网重试或切换账号。</p>
          <div className="flex gap-2">
            <Button onClick={() => window.location.reload()}>重新验证</Button>
            <Button variant="outline" onClick={() => void syncLogout()}>切换账号</Button>
          </div>
        </>
      )}
    </div>
  )
}
