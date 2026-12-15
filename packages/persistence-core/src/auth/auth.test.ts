import { describe, expect, it } from 'vitest'

import { hashPassword, parsePasswordHash, timingSafeEqual, verifyPassword } from './password'
import { LoginRateLimiter } from './rate-limiter'
import { passwordFingerprint, signSession, verifySession } from './session'

const SECRET = 'test-session-secret'

describe('password hash', () => {
  it('round-trips: generated hash verifies the original password', async () => {
    const encoded = await hashPassword('correct horse battery staple')
    expect(encoded.startsWith('pbkdf2$100000$')).toBe(true)
    const result = await verifyPassword('correct horse battery staple', encoded)
    expect(result).toEqual({ valid: true })
  })

  it('rejects a wrong password as mismatch', async () => {
    const encoded = await hashPassword('right')
    const result = await verifyPassword('wrong', encoded)
    expect(result).toEqual({ valid: false, reason: 'mismatch' })
  })

  it('rejects malformed hash format without throwing', async () => {
    const result = await verifyPassword('x', 'not-a-hash')
    expect(result).toEqual({ valid: false, reason: 'invalid_format' })
  })

  it('rejects hash with iterations below the minimum', async () => {
    const encoded = await hashPassword('pw', 1000)
    const result = await verifyPassword('pw', encoded)
    expect(result).toEqual({ valid: false, reason: 'insecure_iterations' })
  })

  it('parsePasswordHash returns null for bad hex and bad parts', () => {
    expect(parsePasswordHash('pbkdf2$1000$zz$ff')).toBeNull()
    expect(parsePasswordHash('pbkdf2$abc$salt$hash')).toBeNull()
    expect(parsePasswordHash('md5$1000$aa$bb')).toBeNull()
  })

  it('timingSafeEqual detects inequality and accepts equality', () => {
    expect(timingSafeEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 3]))).toBe(true)
    expect(timingSafeEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 4]))).toBe(false)
    expect(timingSafeEqual(new Uint8Array([1]), new Uint8Array([1, 2]))).toBe(false)
  })
})

describe('session', () => {
  it('verifies a freshly signed session', async () => {
    const pwd = await passwordFingerprint('pbkdf2-hash-value')
    const token = await signSession(SECRET, 'admin', pwd, 1000)
    const result = await verifySession(SECRET, pwd, token, 1001)
    expect(result.valid).toBe(true)
    if (result.valid) {
      expect(result.payload.sub).toBe('admin')
      expect(result.payload.exp).toBe(1000 + 7 * 24 * 60 * 60)
    }
  })

  it('rejects an expired session', async () => {
    const pwd = await passwordFingerprint('h')
    const token = await signSession(SECRET, 'admin', pwd, 1000)
    const result = await verifySession(SECRET, pwd, token, 1000 + 7 * 24 * 60 * 60 + 1)
    expect(result).toEqual({ valid: false, reason: 'expired' })
  })

  it('invalidates sessions after the password hash changes', async () => {
    const pwdA = await passwordFingerprint('hash-A')
    const pwdB = await passwordFingerprint('hash-B')
    const token = await signSession(SECRET, 'admin', pwdA, 1000)
    const result = await verifySession(SECRET, pwdB, token, 1001)
    expect(result).toEqual({ valid: false, reason: 'bad_signature' })
  })

  it('rejects a tampered payload with bad signature', async () => {
    const pwd = await passwordFingerprint('h')
    const token = await signSession(SECRET, 'admin', pwd, 1000)
    const [payload, signature] = token.split('.')
    // 解码改内容再编码，保留原签名 → 签名必然不匹配
    const json = JSON.parse(
      new TextDecoder().decode(Uint8Array.from(atob(payload.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))),
    ) as { sub: string }
    const forgedPayload = btoa(JSON.stringify({ ...json, sub: 'evil' }))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '')
    const result = await verifySession(SECRET, pwd, `${forgedPayload}.${signature}`, 1001)
    expect(result).toEqual({ valid: false, reason: 'bad_signature' })
  })

  it('rejects a signature signed with a different secret', async () => {
    const pwd = await passwordFingerprint('h')
    const token = await signSession('other-secret', 'admin', pwd, 1000)
    const result = await verifySession(SECRET, pwd, token, 1001)
    expect(result).toEqual({ valid: false, reason: 'bad_signature' })
  })

  it('rejects malformed tokens', async () => {
    const pwd = await passwordFingerprint('h')
    await expect(verifySession(SECRET, pwd, null)).resolves.toEqual({ valid: false, reason: 'malformed' })
    await expect(verifySession(SECRET, pwd, 'no-dot')).resolves.toEqual({ valid: false, reason: 'malformed' })
    await expect(verifySession(SECRET, pwd, 'a.b.c')).resolves.toEqual({ valid: false, reason: 'malformed' })
    await expect(verifySession(SECRET, pwd, 'e30=.e30=.extra')).resolves.toEqual({ valid: false, reason: 'malformed' })
  })
})

describe('LoginRateLimiter', () => {
  it('blocks after max failures within the window', () => {
    const limiter = new LoginRateLimiter(60_000, 5)
    const ip = '1.2.3.4'
    expect(limiter.isBlocked(ip, 0)).toBe(false)
    for (let i = 0; i < 5; i++) {
      limiter.recordFailure(ip, i)
    }
    expect(limiter.isBlocked(ip, 5)).toBe(true)
  })

  it('unblocks after the window slides past failures', () => {
    const limiter = new LoginRateLimiter(60_000, 5)
    const ip = '1.2.3.4'
    for (let i = 0; i < 5; i++) {
      limiter.recordFailure(ip, i)
    }
    expect(limiter.isBlocked(ip, 10)).toBe(true)
    // 窗口滑出最早失败后恢复
    expect(limiter.isBlocked(ip, 60_001)).toBe(false)
  })

  it('reset clears failures after successful login', () => {
    const limiter = new LoginRateLimiter(60_000, 2)
    const ip = '1.2.3.4'
    limiter.recordFailure(ip, 0)
    limiter.recordFailure(ip, 1)
    expect(limiter.isBlocked(ip, 2)).toBe(true)
    limiter.reset(ip)
    expect(limiter.isBlocked(ip, 2)).toBe(false)
  })

  it('tracks sources independently', () => {
    const limiter = new LoginRateLimiter(60_000, 1)
    limiter.recordFailure('1.1.1.1', 0)
    expect(limiter.isBlocked('1.1.1.1', 1)).toBe(true)
    expect(limiter.isBlocked('2.2.2.2', 1)).toBe(false)
  })
})
