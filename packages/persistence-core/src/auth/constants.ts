/** Session 有效期（秒）：默认 7 天 */
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60

/** PBKDF2-SHA256 默认迭代次数 */
export const PBKDF2_DEFAULT_ITERATIONS = 100000

/** 登录明文密码长度上限（字节），防 DoS 型超长输入 */
export const MAX_PASSWORD_LENGTH = 256

/** 登录限流：窗口时长（毫秒） */
export const LOGIN_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000

/** 登录限流：窗口内允许的连续失败次数 */
export const LOGIN_RATE_LIMIT_MAX_FAILURES = 5
