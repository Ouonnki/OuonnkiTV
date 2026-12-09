import { beforeEach, describe, expect, it } from 'vitest'
import pkg from '../../../package.json'
import {
  APP_VERSION,
  RELEASES,
  shouldShowReleaseNotes,
  useUpdateStore,
} from './updateStore'
import { compareSemver } from '@/shared/lib/semver'

describe('changelog 数据守卫', () => {
  it('最新发布条目与 package.json 版本一致，防止双源漂移', () => {
    expect(RELEASES[0]?.version).toBe(pkg.version)
  })

  it('发布条目按版本严格递减且无重复', () => {
    for (let index = 1; index < RELEASES.length; index += 1) {
      expect(compareSemver(RELEASES[index - 1].version, RELEASES[index].version)).toBeGreaterThan(0)
    }
  })

  it('每个条目包含版本、标题、日期与至少一条亮点', () => {
    for (const release of RELEASES) {
      expect(release.version).toBeTruthy()
      expect(release.title).toBeTruthy()
      expect(release.date).toBeTruthy()
      expect(release.highlights.length).toBeGreaterThan(0)
    }
  })
})

describe('shouldShowReleaseNotes', () => {
  it('首访（lastSeen 为 null）不弹', () => {
    expect(shouldShowReleaseNotes(APP_VERSION, null)).toBe(false)
  })

  it('运行版本高于已看版本时弹', () => {
    expect(shouldShowReleaseNotes('2.1.0', '2.0.5')).toBe(true)
  })

  it('版本相同或更低时不弹', () => {
    expect(shouldShowReleaseNotes('2.0.5', '2.0.5')).toBe(false)
    expect(shouldShowReleaseNotes('2.0.5', '2.1.0')).toBe(false)
  })
})

describe('updateStore', () => {
  beforeEach(() => {
    useUpdateStore.setState({ lastSeenVersion: null, dismissedUpstream: null })
  })

  it('markSeen 记录已看版本', () => {
    useUpdateStore.getState().markSeen('2.1.0')
    expect(useUpdateStore.getState().lastSeenVersion).toBe('2.1.0')
  })

  it('dismissUpstream 记录已关闭的上游版本', () => {
    useUpdateStore.getState().dismissUpstream('2.2.0')
    expect(useUpdateStore.getState().dismissedUpstream).toBe('2.2.0')
  })

  it('setChangelogOpen 控制弹窗开关', () => {
    useUpdateStore.getState().setChangelogOpen(true)
    expect(useUpdateStore.getState().changelogOpen).toBe(true)
    useUpdateStore.getState().setChangelogOpen(false)
    expect(useUpdateStore.getState().changelogOpen).toBe(false)
  })
})
