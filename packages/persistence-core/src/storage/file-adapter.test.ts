import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { createEmptyUserState, type UserState } from '../domain/user-state'
import { FileStorageAdapter } from './file-adapter'
import { StorageUnavailableError } from './storage-adapter'

let dirs: string[] = []

async function tempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'persistence-core-'))
  dirs.push(dir)
  return dir
}

afterEach(async () => {
  await Promise.all(dirs.map(dir => fs.rm(dir, { recursive: true, force: true })))
  dirs = []
})

function state(revision = 0): UserState {
  return { ...createEmptyUserState(revision) }
}

describe('FileStorageAdapter', () => {
  it('creates state on first CAS with expectedRevision 0', async () => {
    const adapter = new FileStorageAdapter(await tempDir())
    const result = await adapter.compareAndSetUserState({ userId: 'admin', expectedRevision: 0, state: state() })
    expect(result).toMatchObject({ ok: true, revision: 1 })
    const stored = await adapter.getUserState('admin')
    expect(stored?.revision).toBe(1)
    expect(stored?.userId).toBe('admin')
  })

  it('accepts CAS when revision matches and increments', async () => {
    const adapter = new FileStorageAdapter(await tempDir())
    await adapter.compareAndSetUserState({ userId: 'admin', expectedRevision: 0, state: state() })
    const second = await adapter.compareAndSetUserState({
      userId: 'admin',
      expectedRevision: 1,
      state: { ...state(), favorites: [{ id: 'f1', addedAt: 1, updatedAt: 2 }] },
    })
    expect(second).toMatchObject({ ok: true, revision: 2 })
    const stored = await adapter.getUserState('admin')
    expect(stored?.state.favorites).toHaveLength(1)
  })

  it('rejects CAS with stale revision as conflict, keeping server revision', async () => {
    const adapter = new FileStorageAdapter(await tempDir())
    await adapter.compareAndSetUserState({ userId: 'admin', expectedRevision: 0, state: state() })
    const result = await adapter.compareAndSetUserState({ userId: 'admin', expectedRevision: 0, state: state() })
    expect(result).toEqual({ ok: false, reason: 'revision_conflict', serverRevision: 1 })
  })

  it('rejects CAS against empty server with nonzero expectedRevision', async () => {
    const adapter = new FileStorageAdapter(await tempDir())
    const result = await adapter.compareAndSetUserState({ userId: 'admin', expectedRevision: 5, state: state() })
    expect(result).toEqual({ ok: false, reason: 'revision_conflict', serverRevision: 0 })
  })

  it('serializes concurrent CAS writes so exactly one wins', async () => {
    const adapter = new FileStorageAdapter(await tempDir())
    const results = await Promise.all(
      [1, 2, 3].map(i =>
        adapter.compareAndSetUserState({
          userId: 'admin',
          expectedRevision: 0,
          state: { ...state(), searchHistory: [{ id: `q${i}`, content: 'x', createdAt: 1, updatedAt: 1 }] },
        }),
      ),
    )
    const okCount = results.filter(r => r.ok).length
    const conflictCount = results.filter(r => !r.ok && r.reason === 'revision_conflict').length
    expect(okCount).toBe(1)
    expect(conflictCount).toBe(2)
    const stored = await adapter.getUserState('admin')
    expect(stored?.revision).toBe(1)
  })

  it('quarantines unparseable state file and fails reads as unavailable', async () => {
    const base = await tempDir()
    const adapter = new FileStorageAdapter(base)
    await adapter.compareAndSetUserState({ userId: 'admin', expectedRevision: 0, state: state() })
    const file = path.join(base, 'admin', 'state.json')
    await fs.writeFile(file, '{not json', 'utf-8')

    await expect(adapter.getUserState('admin')).rejects.toBeInstanceOf(StorageUnavailableError)
    const dir = path.join(base, 'admin')
    const corruptFiles = (await fs.readdir(dir)).filter(name => name.endsWith('.corrupt'))
    expect(corruptFiles).toHaveLength(1)
    expect(await fs.readFile(path.join(dir, corruptFiles[0]), 'utf-8')).toBe('{not json')
    // 损坏证据存在期间拒绝读写；deleteUserState 清空目录即人工恢复通道
    const refused = await adapter.compareAndSetUserState({ userId: 'admin', expectedRevision: 0, state: state() })
    expect(refused).toEqual({ ok: false, reason: 'storage_unavailable' })
    await expect(adapter.getUserState('admin')).rejects.toBeInstanceOf(StorageUnavailableError)

    await adapter.deleteUserState('admin')
    const fresh = await adapter.compareAndSetUserState({ userId: 'admin', expectedRevision: 0, state: state() })
    expect(fresh).toMatchObject({ ok: true, revision: 1 })
  })

  it('quarantines schema-invalid state and refuses to overwrite it', async () => {
    const base = await tempDir()
    const adapter = new FileStorageAdapter(base)
    const file = path.join(base, 'admin', 'state.json')
    await fs.mkdir(path.join(base, 'admin'), { recursive: true })
    await fs.writeFile(file, JSON.stringify({ userId: 'admin', state: { schemaVersion: 1, revision: 9 } }), 'utf-8')

    await expect(adapter.getUserState('admin')).rejects.toBeInstanceOf(StorageUnavailableError)
    const result = await adapter.compareAndSetUserState({ userId: 'admin', expectedRevision: 9, state: state() })
    expect(result).toEqual({ ok: false, reason: 'storage_unavailable' })
  })

  it('reports healthCheck unavailable when baseDir path is a file', async () => {
    const base = await tempDir()
    const blocker = path.join(base, 'blocked')
    await fs.writeFile(blocker, 'x', 'utf-8')
    const adapter = new FileStorageAdapter(path.join(blocker, 'data'))
    const health = await adapter.healthCheck()
    expect(health.available).toBe(false)
    expect(health.driver).toBe('file')
  })

  it('reports healthCheck available on writable dir', async () => {
    const adapter = new FileStorageAdapter(await tempDir())
    const health = await adapter.healthCheck()
    expect(health).toEqual({ available: true, driver: 'file' })
  })

  it('self-heals a missing base dir on first write', async () => {
    const base = path.join(await tempDir(), 'nested', 'deeper')
    const adapter = new FileStorageAdapter(base)
    const result = await adapter.compareAndSetUserState({ userId: 'admin', expectedRevision: 0, state: state() })
    expect(result).toMatchObject({ ok: true, revision: 1 })
    const stored = await adapter.getUserState('admin')
    expect(stored).not.toBeNull()
  })

  it('cleans up stale tmp files left by an interrupted write', async () => {
    const base = await tempDir()
    const adapter = new FileStorageAdapter(base)
    await adapter.compareAndSetUserState({ userId: 'admin', expectedRevision: 0, state: state() })
    const dir = path.join(base, 'admin')
    await fs.writeFile(path.join(dir, 'state.json.tmp'), 'leftover', 'utf-8')

    await adapter.getUserState('admin')
    const entries = await fs.readdir(dir)
    expect(entries.filter(name => name.endsWith('.tmp'))).toHaveLength(0)
  })

  it('deletes user state and leaves getUserState empty', async () => {
    const adapter = new FileStorageAdapter(await tempDir())
    await adapter.compareAndSetUserState({ userId: 'admin', expectedRevision: 0, state: state() })
    await adapter.deleteUserState('admin')
    expect(await adapter.getUserState('admin')).toBeNull()
  })

  it('rejects path-traversal userId', async () => {
    const adapter = new FileStorageAdapter(await tempDir())
    await expect(adapter.getUserState('../evil')).rejects.toBeInstanceOf(StorageUnavailableError)
  })

  it('拒绝读取所属用户与目录不一致的数据', async () => {
    const base = await tempDir()
    const adapter = new FileStorageAdapter(base)
    await fs.mkdir(path.join(base, 'member'))
    await fs.writeFile(path.join(base, 'member', 'state.json'), JSON.stringify({ userId: 'admin', state: state() }))
    await expect(adapter.getUserState('member')).rejects.toBeInstanceOf(StorageUnavailableError)
  })
})
