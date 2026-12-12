import { promises as fs } from 'node:fs'
import path from 'node:path'

import { validateUserState, type UserState } from '../domain/user-state'
import { StorageUnavailableError, type CompareAndSetResult, type StorageAdapter, type StoredUserState } from './storage-adapter'

const USER_ID_PATTERN = /^[a-zA-Z0-9_-]+$/
const STATE_FILE = 'state.json'
const CORRUPT_SUFFIX = '.corrupt'

interface StoredFile {
  userId: string
  state: UserState
}

/**
 * 单 JSON 文件存储 Adapter：`<baseDir>/<userId>/state.json`。
 *
 * - 写入原子：先写同目录 `<name>.tmp` 再 rename。
 * - CAS 串行：进程内 promise 链串行化全部读写，临界区内完成 revision 比较。
 * - 损坏防护：解析/校验失败时把原文件改名为 `state.json.<时间戳>.corrupt`
 *   留存；只要证据文件存在，该用户的读写一律以 STORAGE_UNAVAILABLE 拒绝，
 *   不自动覆盖、不静默清空。`deleteUserState` 清空目录即人工恢复通道。
 * - 自愈：写路径递归建目录；每次操作清理上次中断遗留的 `*.tmp`。
 */
export class FileStorageAdapter implements StorageAdapter {
  readonly driver = 'file'
  readonly #baseDir: string
  #queue: Promise<unknown> = Promise.resolve()

  constructor(baseDir: string) {
    this.#baseDir = baseDir
  }

  async getUserState(userId: string): Promise<StoredUserState | null> {
    return this.run(async () => {
      this.assertUserId(userId)
      const dir = this.userDir(userId)
      await this.cleanupTmp(dir)
      if (await this.hasCorruptEvidence(dir)) {
        throw new StorageUnavailableError(
          `state for user "${userId}" was quarantined as corrupt; remove the ${CORRUPT_SUFFIX} file or delete the user state to recover`,
        )
      }
      const file = this.filePath(userId)
      const raw = await this.readFileOrNull(file)
      if (raw === null) return null
      const parsed = this.parseStored(userId, raw)
      if ('state' in parsed) {
        return {
          userId,
          revision: parsed.state.revision,
          updatedAt: parsed.state.updatedAt,
          state: parsed.state,
        }
      }
      await this.quarantine(file)
      throw new StorageUnavailableError(`state file for user "${userId}" is corrupt: ${parsed.error}`)
    })
  }

  async compareAndSetUserState(input: {
    userId: string
    expectedRevision: number
    state: UserState
  }): Promise<CompareAndSetResult> {
    return this.run(async () => {
      const { userId, expectedRevision, state } = input
      this.assertUserId(userId)

      const dir = this.userDir(userId)
      await fs.mkdir(dir, { recursive: true })
      await this.cleanupTmp(dir)
      if (await this.hasCorruptEvidence(dir)) {
        return { ok: false, reason: 'storage_unavailable' }
      }

      const file = this.filePath(userId)
      const raw = await this.readFileOrNull(file)
      let currentRevision = 0
      if (raw !== null) {
        const parsed = this.parseStored(userId, raw)
        if ('error' in parsed) {
          await this.quarantine(file)
          return { ok: false, reason: 'storage_unavailable' }
        }
        currentRevision = parsed.state.revision
        if (currentRevision !== expectedRevision) {
          return { ok: false, reason: 'revision_conflict', serverRevision: currentRevision }
        }
      } else if (expectedRevision !== 0) {
        // 服务端无数据但客户端带着过期 revision：返回冲突而非凭空接受
        return { ok: false, reason: 'revision_conflict', serverRevision: 0 }
      }

      const nextRevision = currentRevision + 1
      const next: StoredFile = {
        userId,
        state: { ...state, revision: nextRevision, updatedAt: new Date().toISOString() },
      }
      await this.writeAtomic(file, JSON.stringify(next, null, 2))
      return { ok: true, revision: nextRevision, updatedAt: next.state.updatedAt }
    })
  }

  async deleteUserState(userId: string): Promise<void> {
    return this.run(async () => {
      this.assertUserId(userId)
      await fs.rm(this.userDir(userId), { recursive: true, force: true })
    })
  }

  async healthCheck(): Promise<{ available: boolean; driver: string; message?: string }> {
    try {
      const probeDir = this.#baseDir
      await fs.mkdir(probeDir, { recursive: true })
      const probe = path.join(probeDir, `.healthcheck-${process.pid}.tmp`)
      await fs.writeFile(probe, 'ok', 'utf-8')
      await fs.unlink(probe)
      return { available: true, driver: this.driver }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return { available: false, driver: this.driver, message }
    }
  }

  /** 串行化执行，保证 CAS 临界区原子性 */
  private run<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.#queue.then(fn, fn)
    this.#queue = next.catch(() => undefined)
    return next
  }

  private assertUserId(userId: string): void {
    if (!USER_ID_PATTERN.test(userId)) {
      throw new StorageUnavailableError(`invalid userId: ${userId}`)
    }
  }

  private userDir(userId: string): string {
    return path.join(this.#baseDir, userId)
  }

  private filePath(userId: string): string {
    return path.join(this.userDir(userId), STATE_FILE)
  }

  private async readFileOrNull(file: string): Promise<string | null> {
    try {
      return await fs.readFile(file, 'utf-8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw new StorageUnavailableError(`state file read failed: ${(error as Error).message}`)
    }
  }

  /** 返回含 state 表示合法；含 error 表示损坏原因（尚未隔离） */
  private parseStored(userId: string, raw: string): { state: UserState } | { error: string } {
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      return { error: 'unparseable JSON' }
    }
    const envelope = parsed as StoredFile | null
    if (!envelope || typeof envelope.userId !== 'string' || !envelope.state) {
      return { error: 'invalid envelope' }
    }
    const result = validateUserState(envelope.state)
    if (!result.ok) {
      return { error: result.message ?? 'invalid state schema' }
    }
    return { state: envelope.state }
  }

  private async quarantine(file: string): Promise<void> {
    await fs.rename(file, `${file}.${Date.now()}${CORRUPT_SUFFIX}`).catch(() => undefined)
  }

  private async hasCorruptEvidence(dir: string): Promise<boolean> {
    try {
      const entries = await fs.readdir(dir)
      return entries.some(name => name.startsWith(`${STATE_FILE}.`) && name.endsWith(CORRUPT_SUFFIX))
    } catch {
      return false
    }
  }

  private async cleanupTmp(dir: string): Promise<void> {
    let entries: string[]
    try {
      entries = await fs.readdir(dir)
    } catch {
      return
    }
    await Promise.all(
      entries.filter(name => name.endsWith('.tmp')).map(name => fs.rm(path.join(dir, name), { force: true })),
    )
  }

  private async writeAtomic(file: string, content: string): Promise<void> {
    const tmp = `${file}.tmp`
    await fs.writeFile(tmp, content, 'utf-8')
    await fs.rename(tmp, file)
  }
}
