import { expect, it } from 'vitest'
import { blockedByMember, parseSyncUser, type MemberUser } from '@/shared/lib/household'
import { mergeUserState, type CoreUserState } from './merge'
import { restrictMemberState } from './memberState'

const member: MemberUser = {
  id: 'm_alice', username: 'alice', role: 'member',
  sourceIds: ['sub:list:one'], blockedKeywords: ['禁用', 'trailer'],
}

const source = { id: 'sub:list:one', name: '已分配', isEnabled: true, url: 'https://allowed.example/' }
const server: CoreUserState = {
  schemaVersion: 1, revision: 2, updatedAt: '2026-12-12T00:00:00.000Z',
  favorites: [], viewingHistory: [], searchHistory: [], videoSources: [source], sourcesVersion: 2,
}

it('成员只能合并个人开关，不会恢复丢失授权的渠道、旧接口地址和被过滤的记录', () => {
  const local: CoreUserState = {
    ...server, sourcesVersion: 3,
    videoSources: [{ ...source, url: 'https://old.example', isEnabled: false }, { ...source, id: 'removed' }],
    searchHistory: ['普通搜索', '禁用标题', 'ＴＲＡＩＬＥＲ'].map(content => ({
      id: content, content, createdAt: 1, updatedAt: 1,
    })),
    viewingHistory: [source.id, 'removed'].map(sourceCode => ({
      sourceCode, recordType: 'cms', title: '剧集', episodeIndex: 2, vodId: '1', timestamp: 10,
      duration: 100, playbackPosition: 20, sourceName: '名称', imageUrl: '',
    })),
  }
  const merged = mergeUserState(local, server)
  const state = restrictMemberState(merged, server, member, local)
  expect(state.videoSources).toEqual([{ ...source, isEnabled: false }])
  expect(state.viewingHistory.map(h => h.sourceCode)).toEqual([source.id])
  expect(state.searchHistory.map(h => h.content)).toEqual(['普通搜索'])
  expect(restrictMemberState(merged, server, null, local)).toBe(merged)
})

it('同一同步版本也按最新授权更新来源，管理员与本地访客不应用成员屏蔽词', () => {
  const revoked = { ...server, videoSources: [] }
  expect(restrictMemberState(server, revoked, member, server).videoSources).toEqual([])
  expect(blockedByMember(member, 'Trailer')).toBe(true)
  expect(blockedByMember(null, 'Trailer')).toBe(false)
  expect(blockedByMember({ id: 'admin', role: 'admin' }, 'Trailer')).toBe(false)
  expect(parseSyncUser(member)).toEqual(member)
  expect(parseSyncUser({ ...member, id: 'admin' })).toBeNull()
  expect(parseSyncUser({ ...member, sourceIds: [42] })).toBeNull()
})
