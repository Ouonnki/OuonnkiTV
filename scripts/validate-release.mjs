import { readFileSync } from 'node:fs'

/**
 * 发版一致性校验：tag、package.json、changelog.json 三方版本一致。
 * 用法：node scripts/validate-release.mjs [期望版本号（如 v2.1.0 或 2.1.0）]
 */

const SEMVER_PATTERN = /^\d+\.\d+\.\d+$/

const readJson = path => JSON.parse(readFileSync(path, 'utf8'))
const normalize = version => version.replace(/^v/, '')

const pkg = readJson('package.json')
const changelog = readJson('changelog.json')

const failures = []

const expectedRaw = process.argv[2]
const expected = expectedRaw ? normalize(expectedRaw) : null
const pkgVersion = normalize(pkg.version)
const changelogVersion = normalize(changelog.releases?.[0]?.version ?? '')

if (!SEMVER_PATTERN.test(pkgVersion)) {
  failures.push(`package.json 版本号 "${pkg.version}" 不是合法的 x.y.z`)
}

if (!SEMVER_PATTERN.test(changelogVersion)) {
  failures.push(`changelog.json 最新条目版本 "${changelog.releases?.[0]?.version}" 不是合法的 x.y.z`)
}

if (expected && !SEMVER_PATTERN.test(expected)) {
  failures.push(`传入的期望版本号 "${expectedRaw}" 不是合法的 x.y.z`)
}

if (expected && expected !== pkgVersion) {
  failures.push(`tag 与 package.json 不一致：期望 ${expected}，实际 ${pkgVersion}`)
}

if (expected && expected !== changelogVersion) {
  failures.push(`tag 与 changelog.json 不一致：期望 ${expected}，实际 ${changelogVersion}`)
}

if (pkgVersion !== changelogVersion) {
  failures.push(`package.json (${pkgVersion}) 与 changelog.json 最新条目 (${changelogVersion}) 不一致`)
}

if (failures.length > 0) {
  console.error('发版校验失败：')
  for (const failure of failures) {
    console.error(`  - ${failure}`)
  }
  process.exit(1)
}

console.log(`发版校验通过：v${pkgVersion}（package.json 与 changelog.json 一致）`)
