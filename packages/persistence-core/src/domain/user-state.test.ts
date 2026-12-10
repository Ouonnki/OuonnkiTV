import { describe, expect, it } from 'vitest'
import {
  CURRENT_SCHEMA_VERSION,
  createEmptyUserState,
  validateUserState,
  type UserState,
} from './user-state'

function validState(): UserState {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    revision: 3,
    updatedAt: '2026-12-10T00:00:00.000Z',
    favorites: [
      {
        id: 'tmdb_movie_1',
        addedAt: 1000,
        updatedAt: 2000,
        media: { id: 1, title: 'x' },
      },
    ],
    viewingHistory: [
      {
        recordType: 'cms',
        title: 't',
        episodeIndex: 1,
        sourceCode: 's',
        vodId: 'v',
        timestamp: 3000,
        playbackPosition: 30,
        duration: 300,
      },
    ],
    searchHistory: [{ id: 'q1', content: 'hello', createdAt: 1000, updatedAt: 1000 }],
    settings: { network: { isProxyEnabled: true } },
    settingsVersion: 5,
    videoSources: [{ id: 'src-1', name: '源', url: 'https://x', isEnabled: true }],
    sourcesVersion: 2,
    subscriptions: [{ id: 'sub-1', name: '订阅', url: 'https://y' }],
    subscriptionsVersion: 1,
    tombstones: [{ id: 'fav:tmdb_movie_2', deletedAt: 1710000001000 }],
  }
}

describe('validateUserState', () => {
  it('accepts a valid state', () => {
    expect(validateUserState(validState())).toEqual({ ok: true })
  })

  it('accepts an empty state', () => {
    expect(validateUserState(createEmptyUserState())).toEqual({ ok: true })
  })

  it('rejects non-object input', () => {
    const result = validateUserState(null)
    expect(result.ok).toBe(false)
    expect(result.code).toBe('INVALID_STATE_SCHEMA')
  })

  it('rejects missing scalar fields', () => {
    const state = validState() as unknown as Record<string, unknown>
    delete state.revision
    delete state.updatedAt
    const result = validateUserState(state)
    expect(result.code).toBe('INVALID_STATE_SCHEMA')
    expect(result.message).toContain('revision')
    expect(result.message).toContain('updatedAt')
  })

  it('rejects future schemaVersion as unsupported', () => {
    const state = validState()
    const result = validateUserState({ ...state, schemaVersion: CURRENT_SCHEMA_VERSION + 1 })
    expect(result.code).toBe('UNSUPPORTED_SCHEMA_VERSION')
  })

  it('rejects older schemaVersion as unsupported', () => {
    const state = validState()
    const result = validateUserState({ ...state, schemaVersion: 0 })
    expect(result.code).toBe('UNSUPPORTED_SCHEMA_VERSION')
  })

  it('rejects missing schemaVersion as invalid schema', () => {
    const state = validState() as unknown as Record<string, unknown>
    delete state.schemaVersion
    expect(validateUserState(state).code).toBe('INVALID_STATE_SCHEMA')
  })

  it('rejects non-array collections', () => {
    const state = validState() as unknown as Record<string, unknown>
    state.favorites = 'oops'
    const result = validateUserState(state)
    expect(result.code).toBe('INVALID_STATE_SCHEMA')
    expect(result.message).toContain('favorites')
  })

  it('rejects favorite items with wrong field types', () => {
    const state = validState()
    state.favorites = [
      { id: 1, addedAt: 'x', updatedAt: true },
    ] as unknown as UserState['favorites']
    const result = validateUserState(state)
    expect(result.code).toBe('INVALID_STATE_SCHEMA')
    expect(result.message).toContain('id')
  })

  it('rejects history items with wrong recordType', () => {
    const state = validState()
    state.viewingHistory = [
      { ...state.viewingHistory[0], recordType: 'unknown' },
    ] as unknown as UserState['viewingHistory']
    const result = validateUserState(state)
    expect(result.code).toBe('INVALID_STATE_SCHEMA')
    expect(result.message).toContain('recordType')
  })

  it('rejects search history items missing content', () => {
    const state = validState()
    state.searchHistory = [{ id: 'q1', createdAt: 1, updatedAt: 1 }] as unknown as UserState['searchHistory']
    const result = validateUserState(state)
    expect(result.code).toBe('INVALID_STATE_SCHEMA')
    expect(result.message).toContain('content')
  })

  it('rejects non-integer revision', () => {
    const state = validState()
    const result = validateUserState({ ...state, revision: 1.5 })
    expect(result.code).toBe('INVALID_STATE_SCHEMA')
    expect(result.message).toContain('revision')
  })

  it('accepts state without optional extended fields (legacy client)', () => {
    const state = validState()
    delete state.settings
    delete state.settingsVersion
    delete state.videoSources
    delete state.sourcesVersion
    delete state.subscriptions
    delete state.subscriptionsVersion
    expect(validateUserState(state)).toEqual({ ok: true })
  })

  it('rejects non-object settings', () => {
    const state = validState()
    const result = validateUserState({ ...state, settings: 'nope' })
    expect(result.ok).toBe(false)
    expect(result.message).toContain('settings')
  })

  it('rejects id-less video source and subscription items', () => {
    const state = validState()
    const badSources = validateUserState({ ...state, videoSources: [{ name: 'x' }] })
    expect(badSources.ok).toBe(false)
    expect(badSources.message).toContain('videoSources')
    const badSubs = validateUserState({ ...state, subscriptions: [{ id: 1 }] })
    expect(badSubs.ok).toBe(false)
    expect(badSubs.message).toContain('subscriptions')
  })

  it('rejects non-array or negative version counters', () => {
    const state = validState()
    const badArray = validateUserState({ ...state, videoSources: 'nope' })
    expect(badArray.ok).toBe(false)
    expect(badArray.message).toContain('videoSources')
    const badVersion = validateUserState({ ...state, sourcesVersion: -1 })
    expect(badVersion.ok).toBe(false)
    expect(badVersion.message).toContain('sourcesVersion')
  })

  it('rejects tombstone items with wrong shape', () => {
    const state = validState()
    const noId = validateUserState({ ...state, tombstones: [{ deletedAt: 1 }] })
    expect(noId.ok).toBe(false)
    expect(noId.message).toContain('tombstones')
    const badTime = validateUserState({ ...state, tombstones: [{ id: 'fav:x', deletedAt: 'soon' }] })
    expect(badTime.ok).toBe(false)
    expect(badTime.message).toContain('tombstones')
    const notArray = validateUserState({ ...state, tombstones: {} })
    expect(notArray.ok).toBe(false)
    expect(notArray.message).toContain('tombstones')
  })
})
