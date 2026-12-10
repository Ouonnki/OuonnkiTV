/**
 * 管理员密码哈希校验。
 *
 * 哈希格式：`pbkdf2$<iterations>$<saltHex>$<hashHex>`（PBKDF2-SHA256）。
 * 使用 Web Crypto（globalThis.crypto），平台无关。
 */

import { MAX_PASSWORD_LENGTH, PBKDF2_DEFAULT_ITERATIONS } from './constants'

export interface ParsedPasswordHash {
  iterations: number
  salt: Uint8Array
  hash: Uint8Array
}

export interface PasswordVerifyResult {
  valid: boolean
  reason?: 'invalid_format' | 'insecure_iterations' | 'mismatch'
}

/** 解析 `ADMIN_PASSWORD_HASH`；格式非法返回 null */
export function parsePasswordHash(encoded: string): ParsedPasswordHash | null {
  const parts = encoded.split('$')
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return null
  const iterations = Number(parts[1])
  if (!Number.isInteger(iterations) || iterations <= 0) return null
  const salt = hexToBytes(parts[2])
  const hash = hexToBytes(parts[3])
  if (!salt || !hash) return null
  return { iterations, salt, hash }
}

/** 校验明文密码是否匹配哈希；格式错误也返回失败而非抛错（避免把配置错误当成功） */
export async function verifyPassword(password: string, encoded: string): Promise<PasswordVerifyResult> {
  if (password.length > MAX_PASSWORD_LENGTH) {
    return { valid: false, reason: 'mismatch' }
  }
  const parsed = parsePasswordHash(encoded)
  if (!parsed) return { valid: false, reason: 'invalid_format' }
  if (parsed.iterations < PBKDF2_DEFAULT_ITERATIONS) {
    return { valid: false, reason: 'insecure_iterations' }
  }
  const computed = await pbkdf2(password, parsed.salt, parsed.iterations)
  if (!timingSafeEqual(computed, parsed.hash)) {
    return { valid: false, reason: 'mismatch' }
  }
  return { valid: true }
}

/** 生成 `pbkdf2$<iterations>$<saltHex>$<hashHex>` 哈希（供 CLI 生成脚本与测试使用） */
export async function hashPassword(
  password: string,
  iterations = PBKDF2_DEFAULT_ITERATIONS,
): Promise<string> {
  if (password.length > MAX_PASSWORD_LENGTH) {
    throw new Error(`password exceeds ${MAX_PASSWORD_LENGTH} characters`)
  }
  const salt = new Uint8Array(16)
  crypto.getRandomValues(salt)
  const hash = await pbkdf2(password, salt, iterations)
  return `pbkdf2$${iterations}$${bytesToHex(salt)}$${bytesToHex(hash)}`
}

export function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const encoder = new TextEncoder()
  const key = encoder.encode(password)
  return crypto.subtle
    .importKey('raw', key, 'PBKDF2', false, ['deriveBits'])
    .then(keyMaterial =>
      crypto.subtle.deriveBits(
        { name: 'PBKDF2', hash: 'SHA-256', salt: salt as unknown as BufferSource, iterations },
        keyMaterial,
        256,
      ),
    )
    .then(bits => new Uint8Array(bits))
}

/** 常量时间比较：先比长度，再全量异或 */
export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i]
  }
  return diff === 0
}

export function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) return null
  const bytes = new Uint8Array(hex.length / 2)
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  }
  return bytes
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')
}
