import { create } from 'zustand'
import { devtools, persist } from 'zustand/middleware'
import { immer } from 'zustand/middleware/immer'
import changelogManifest from '../../../changelog.json'
import { compareSemver } from '@/shared/lib/semver'

export interface ReleaseLink {
  label: string
  href: string
}

export interface ReleaseEntry {
  version: string
  date: string
  title: string
  highlights: string[]
  fixes?: string[]
  breaking?: string[]
  links?: ReleaseLink[]
}

interface ChangelogManifest {
  schema: number
  releases: ReleaseEntry[]
}

const manifest = changelogManifest as ChangelogManifest

// 构建期注入的运行版本，见 vite.config.ts 的 define
declare const __APP_VERSION__: string

export const APP_VERSION: string = __APP_VERSION__

const formatDate = (dateStr: string) =>
  new Date(dateStr).toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })

/** 打入 bundle 的发布说明，日期格式化为中文长格式 */
export const RELEASES: ReleaseEntry[] = manifest.releases.map(release => ({
  ...release,
  date: formatDate(release.date),
}))

/**
 * 是否展示发布说明弹窗：lastSeen 为 null（首次访问）不弹，
 * 仅当运行版本高于上次已看版本时提示。
 */
export function shouldShowReleaseNotes(running: string, lastSeen: string | null): boolean {
  return lastSeen !== null && compareSemver(running, lastSeen) > 0
}

interface UpdateState {
  // 已看过发布说明的运行版本；null = 本地无记录（首访语义）
  lastSeenVersion: string | null
  // 已手动关闭的上游横幅版本；新版本出现时重新提示
  dismissedUpstream: string | null
  // 更新弹窗（发布说明）开关，不持久化
  changelogOpen: boolean
}

interface UpdateActions {
  markSeen: (version: string) => void
  dismissUpstream: (version: string) => void
  setChangelogOpen: (open: boolean) => void
}

type UpdateStore = UpdateState & UpdateActions

export const useUpdateStore = create<UpdateStore>()(
  devtools(
    persist(
      immer<UpdateStore>(set => ({
        lastSeenVersion: null,
        dismissedUpstream: null,
        changelogOpen: false,

        markSeen: version => {
          set(state => {
            state.lastSeenVersion = version
          })
        },

        dismissUpstream: version => {
          set(state => {
            state.dismissedUpstream = version
          })
        },

        setChangelogOpen: open => {
          set(state => {
            state.changelogOpen = open
          })
        },
      })),
      {
        name: 'ouonnki-tv-update-state',
        version: 2,
        partialize: state => ({
          lastSeenVersion: state.lastSeenVersion,
          dismissedUpstream: state.dismissedUpstream,
        }),
      },
    ),
    {
      name: 'UpdateStore',
    },
  ),
)
