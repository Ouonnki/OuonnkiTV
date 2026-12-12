import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import { getPublicEnv } from '@/shared/config/runtimeEnv'
import { startSyncSession, stopSyncSession } from '@/shared/sync/syncClient'
import {
  currentUser, needsAccountCheck, parseSyncUser, selectAccount, switchingAccount,
} from '@/shared/lib/household'

interface AuthState {
  sessionToken: string | null
  salt: string | null
  isInitialized: boolean
}

interface AuthActions {
  /** 客户端访问密码（OKI_ACCESS_PASSWORD）登录，AuthGuard 使用 */
  login: (password: string) => Promise<boolean>
  logout: () => void
  validateSession: () => Promise<boolean>
  /** 服务端持久化管理员登录（服务端校验，成功后启动同步） */
  syncLogin: (password: string, username?: string) => Promise<boolean>
  syncLogout: () => Promise<void>
}

type AuthStore = AuthState & AuthActions

// Helper to generate a random salt
const generateSalt = () => {
  const array = new Uint8Array(16)
  window.crypto.getRandomValues(array)
  return Array.from(array)
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')
}

// Helper to compute SHA-256 hash
const computeHash = async (message: string) => {
  const msgBuffer = new TextEncoder().encode(message)
  const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer)
  const hashArray = Array.from(new Uint8Array(hashBuffer))
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('')
}

export const useAuthStore = create<AuthStore>()(
  persist(
    (set, get) => ({
      sessionToken: null,
      salt: null,
      isInitialized: false,

      login: async (password: string) => {
        const correctPassword = getPublicEnv('OKI_ACCESS_PASSWORD')
        // If no password configured, always allow
        if (!correctPassword) {
          return true
        }

        if (password === correctPassword) {
          const salt = generateSalt()
          const token = await computeHash(correctPassword + salt)
          set({ sessionToken: token, salt, isInitialized: true })
          return true
        }
        return false
      },

      logout: () => set({ sessionToken: null, salt: null, isInitialized: true }),

      validateSession: async () => {
        const { sessionToken, salt } = get()
        const correctPassword = getPublicEnv('OKI_ACCESS_PASSWORD')

        // If no password configured, always valid
        if (!correctPassword) {
          return true
        }

        // If no token or salt, invalid
        if (!sessionToken || !salt) {
          return false
        }

        // Re-compute hash to verify
        const expectedToken = await computeHash(correctPassword + salt)
        if (sessionToken === expectedToken) {
          return true
        } else {
          // Invalid token (tampered or changed password), clear it
          set({ sessionToken: null, salt: null })
          return false
        }
      },

      syncLogin: async (password: string, username?: string) => {
        try {
          const response = await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ password, username: username?.trim() || undefined }),
          })
          if (!response.ok) {
            return false
          }
          const user = parseSyncUser((await response.json()).user)
          if (!user || switchingAccount()) return false
          stopSyncSession()
          await startSyncSession(user)
          return true
        } catch {
          return false
        }
      },

      syncLogout: async () => {
        const user = currentUser()
        stopSyncSession()
        try {
          await fetch('/api/auth/logout', {
            method: 'POST',
            headers: { 'X-Oki-User': user?.id ?? 'admin' },
            keepalive: true,
          })
        } catch {
          // 网络失败也停止本地同步，下次登录重新建立
        }
        if (user || needsAccountCheck) selectAccount(null)
      },
    }),
    {
      name: 'auth-storage',
      storage: createJSONStorage(() => sessionStorage),
      partialize: state => ({ sessionToken: state.sessionToken, salt: state.salt }),
    },
  ),
)
