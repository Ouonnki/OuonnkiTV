import { create } from 'zustand'
import { toast } from 'sonner'
import { accountKey, isMember, switchingAccount } from '@/shared/lib/household'

const key = accountKey('ouonnki-tv-live-enabled')

export function canManageLive() {
  return !isMember() && !switchingAccount()
}

function enabledLocally() {
  try {
    return canManageLive() && localStorage.getItem(key) === 'true'
  } catch {
    return false
  }
}

export const useLiveSettings = create<{ enabled: boolean; setEnabled: (enabled: boolean) => void }>(
  set => ({
    enabled: enabledLocally(),
    setEnabled(enabled) {
      if (!canManageLive()) return
      try {
        localStorage.setItem(key, String(enabled))
        set({ enabled })
      } catch {
        toast.error('无法保存直播开关，请检查浏览器存储设置')
      }
    },
  }),
)
