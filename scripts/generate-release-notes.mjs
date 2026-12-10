import { readFileSync } from 'node:fs'

/**
 * 从 changelog.json 最新条目生成 GitHub Release 标题与正文（stdout 输出 JSON {title, body}）。
 * 用法：node scripts/generate-release-notes.mjs <tag> [--image <镜像仓库地址，如 ghcr.io/owner/ouonnkitv>]
 * 版本防呆：changelog 最新条目与 tag 不一致、或必填字段缺失时 exit 1，不产出内容。
 */

const SEMVER_PATTERN = /^\d+\.\d+\.\d+$/
const normalize = version => version.replace(/^v/, '')

const failures = []

const tagRaw = process.argv[2]
const imageFlagIndex = process.argv.indexOf('--image')
const image = imageFlagIndex !== -1 ? process.argv[imageFlagIndex + 1] : null
const version = tagRaw ? normalize(tagRaw) : ''

if (!SEMVER_PATTERN.test(version)) {
  failures.push(`tag "${tagRaw ?? ''}" 不是合法的 v x.y.z`)
}

if (imageFlagIndex !== -1 && (!image || image.startsWith('--'))) {
  failures.push('--image 缺少镜像仓库地址参数')
}

const entry = JSON.parse(readFileSync('changelog.json', 'utf8')).releases?.[0] ?? null

if (!entry) {
  failures.push('changelog.json 没有 releases 条目')
} else {
  if (!SEMVER_PATTERN.test(normalize(entry.version ?? ''))) {
    failures.push(`changelog.json 最新条目版本 "${entry.version}" 不是合法的 x.y.z`)
  } else if (version && normalize(entry.version) !== version) {
    failures.push(`tag 与 changelog.json 不一致：期望 ${version}，实际 ${normalize(entry.version)}`)
  }
  if (typeof entry.title !== 'string' || !entry.title.trim()) {
    failures.push('changelog.json 最新条目缺少 title')
  }
  if (typeof entry.date !== 'string' || !entry.date.trim()) {
    failures.push('changelog.json 最新条目缺少 date')
  }
}

if (failures.length > 0) {
  console.error('生成 Release 失败：')
  for (const failure of failures) {
    console.error(`  - ${failure}`)
  }
  process.exit(1)
}

const addSection = (name, items) =>
  Array.isArray(items) && items.length > 0
    ? [`### ${name}`, ...items.map(item => `- ${item}`)]
    : []

const body = [
  [`## ${entry.title}（${entry.date}）`],
  addSection('Highlights', entry.highlights),
  addSection('Fixes', entry.fixes),
  addSection('Breaking Changes', entry.breaking),
  image ? ['### Docker', `\`docker pull ${image}:${version}\``] : [],
]
  .filter(section => section.length > 0)
  .map(section => section.join('\n'))
  .join('\n\n')

console.log(JSON.stringify({ title: `v${version} – ${entry.title}`, body }))
