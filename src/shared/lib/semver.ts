const SEMVER_PATTERN = /^(\d+)\.(\d+)\.(\d+)$/

/** 解析 x.y.z；非法输入返回 null */
export function parseSemver(version: string): [number, number, number] | null {
  const match = SEMVER_PATTERN.exec(version.trim())
  if (!match) return null
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

/**
 * 比较两个语义化版本：a > b 返回 1，a < b 返回 -1，相等返回 0。
 * 任一侧非法时返回 0（无法判定，视为不更新）。
 */
export function compareSemver(a: string, b: string): number {
  const parsedA = parseSemver(a)
  const parsedB = parseSemver(b)
  if (!parsedA || !parsedB) return 0
  for (let index = 0; index < 3; index += 1) {
    if (parsedA[index] !== parsedB[index]) {
      return parsedA[index] > parsedB[index] ? 1 : -1
    }
  }
  return 0
}
