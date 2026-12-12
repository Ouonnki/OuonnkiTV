/**
 * HMAC-SHA256 签名 Session。
 *
 * 格式：`base64url(JSON payload).base64url(HMAC-SHA256(payload, SESSION_SECRET))`
 * payload：`{ sub, iat, exp, pwd }`。`pwd` 为当前 ADMIN_PASSWORD_HASH 的
 * SHA-256 指纹（前 16 字节 hex），密码变更后旧 Session 自动失效。
 */

import { SESSION_TTL_SECONDS } from './constants'
import { timingSafeEqual } from './password'

export interface SessionPayload {
  sub: string
  iat: number
  exp: number
  pwd: string
}

export type SessionVerifyResult =
  | { valid: true; payload: SessionPayload }
  | { valid: false; reason: 'malformed' | 'bad_signature' | 'expired' }

/** 计算 ADMIN_PASSWORD_HASH 的指纹（绑定 Session 生命周期） */
export async function passwordFingerprint(passwordHash: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(passwordHash))
  const bytes = new Uint8Array(digest).slice(0, 16)
  return Array.from(bytes)
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')
}

export async function signSession(
  secret: string,
  subject: string,
  pwdFingerprint: string,
  nowSeconds = Math.floor(Date.now() / 1000),
  ttlSeconds = SESSION_TTL_SECONDS,
): Promise<string> {
  const payload: SessionPayload = {
    sub: subject,
    iat: nowSeconds,
    exp: nowSeconds + ttlSeconds,
    pwd: pwdFingerprint,
  }
  const encodedPayload = base64UrlEncode(JSON.stringify(payload))
  const signature = await hmac(secret, encodedPayload)
  return `${encodedPayload}.${signature}`
}

export async function verifySession(
  secret: string,
  pwdFingerprint: string | ((subject: string) => Promise<string | null>),
  token: string | undefined | null,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<SessionVerifyResult> {
  if (!token) return { valid: false, reason: 'malformed' }
  const dot = token.indexOf('.')
  if (dot <= 0 || token.indexOf('.', dot + 1) !== -1) return { valid: false, reason: 'malformed' }
  const encodedPayload = token.slice(0, dot)
  const signature = token.slice(dot + 1)

  let payload: SessionPayload
  try {
    payload = JSON.parse(base64UrlDecode(encodedPayload)) as SessionPayload
  } catch {
    return { valid: false, reason: 'malformed' }
  }
  if (
    typeof payload?.sub !== 'string' ||
    typeof payload?.exp !== 'number' ||
    typeof payload?.iat !== 'number' ||
    typeof payload?.pwd !== 'string'
  ) {
    return { valid: false, reason: 'malformed' }
  }

  const expected = await hmac(secret, encodedPayload)
  if (signature.length !== expected.length || !timingSafeEqual(encodeBytes(signature), encodeBytes(expected))) {
    return { valid: false, reason: 'bad_signature' }
  }
  if (payload.exp <= nowSeconds) {
    return { valid: false, reason: 'expired' }
  }
  // 先校验签名，再按已认证的主体查找当前密码和权限版本。
  const expectedFingerprint = typeof pwdFingerprint === 'string' ? pwdFingerprint : await pwdFingerprint(payload.sub)
  if (payload.pwd !== expectedFingerprint) {
    return { valid: false, reason: 'bad_signature' }
  }
  return { valid: true, payload }
}

function hmac(secret: string, message: string): Promise<string> {
  const encoder = new TextEncoder()
  return crypto.subtle
    .importKey(
      'raw',
      encoder.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    )
    .then(key => crypto.subtle.sign('HMAC', key, encoder.encode(message)))
    .then(signature => base64UrlEncodeBytes(new Uint8Array(signature)))
}

function encodeBytes(value: string): Uint8Array {
  return new TextEncoder().encode(value)
}

function base64UrlEncode(value: string): string {
  return base64UrlEncodeBytes(new TextEncoder().encode(value))
}

function base64UrlEncodeBytes(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function base64UrlDecode(value: string): string {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}
