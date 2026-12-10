#!/usr/bin/env node
/**
 * Stop hook：本次会话改动了映射到 openspec spec 的代码，但未同步对应 spec 文件时拦截（exit 2）。
 * 输入：stdin JSON（Claude Code Stop hook 协议，取 transcript_path 与 stop_hook_active）。
 * 拦截后 stderr 提示会回传给 agent；第二次停止（stop_hook_active=true）放行，防止死循环。
 */
import { createReadStream, existsSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

// 代码路径 → spec capability 映射。字符串为精确文件；以 / 结尾为目录前缀。
// video-source-management 排在 cms-core-engine 前面，source/ 子目录只归前者管。
const CODE_SPEC_MAP = [
  {
    spec: 'design-language',
    patterns: [
      'src/shared/components/common/Surface.tsx',
      'src/shared/components/ui/navbar.tsx',
      'src/app/layouts/MainLayout.tsx',
    ],
  },
  {
    spec: 'update-module',
    patterns: [
      'changelog.json',
      'scripts/validate-release.mjs',
      'scripts/generate-release-notes.mjs',
      '.github/workflows/validate-release.yml',
      'src/shared/lib/semver.ts',
      'src/shared/store/updateStore.ts',
      'src/shared/hooks/useUpdateCheck.ts',
      'src/shared/components/common/UpdateBanner.tsx',
      'src/shared/components/UpdateModal.tsx',
      'src/shared/components/changelog/',
    ],
  },
  {
    spec: 'proxy-architecture',
    patterns: [
      'shared/proxy-core.js',
      'api/proxy.ts',
      'functions/proxy.ts',
      'netlify/functions/proxy.ts',
      'src/middleware/',
      'proxy-server.js',
      'nginx.conf',
    ],
  },
  {
    spec: 'video-source-management',
    patterns: ['packages/cms-core/src/source/'],
  },
  {
    spec: 'cms-core-engine',
    patterns: ['packages/cms-core/', '.github/workflows/publish-cms-core.yml'],
  },
]

const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])

function toRel(p) {
  if (typeof p !== 'string' || p.length === 0) return null
  const abs = path.resolve(ROOT, p)
  if (abs !== ROOT && !abs.startsWith(ROOT + path.sep)) return null
  return path.relative(ROOT, abs).split(path.sep).join('/')
}

function matches(rel, pattern) {
  return pattern.endsWith('/') ? rel.startsWith(pattern) : rel === pattern
}

function specTouched(files, cap) {
  return files.some(
    (p) =>
      p.startsWith(`openspec/specs/${cap}/`) ||
      (p.startsWith('openspec/changes/') && p.includes(`/specs/${cap}/`)),
  )
}

async function editedFiles(transcriptPath) {
  const files = new Set()
  if (!transcriptPath || !existsSync(transcriptPath)) return files
  const rl = createInterface({ input: createReadStream(transcriptPath), crlfDelay: Infinity })
  for await (const line of rl) {
    let entry
    try {
      entry = JSON.parse(line)
    } catch {
      continue
    }
    const content = entry?.message?.content
    if (!Array.isArray(content)) continue
    for (const block of content) {
      if (block?.type !== 'tool_use' || !EDIT_TOOLS.has(block.name)) continue
      const rel = toRel(block.input?.file_path)
      if (rel) files.add(rel)
    }
  }
  return files
}

function readStdin() {
  return new Promise((resolve) => {
    let data = ''
    process.stdin.setEncoding('utf8')
    process.stdin.on('data', (c) => (data += c))
    process.stdin.on('end', () => resolve(data))
  })
}

const input = JSON.parse((await readStdin()) || '{}')

// 第二次停止放行：给 agent 一次强制检查的机会，不无限拦截。
if (input.stop_hook_active) process.exit(0)

const files = [...(await editedFiles(input.transcript_path))]
const violations = []
for (const { spec, patterns } of CODE_SPEC_MAP) {
  const hit = files.filter((f) => patterns.some((p) => matches(f, p)))
  if (hit.length > 0 && !specTouched(files, spec)) violations.push({ spec, hit })
}

if (violations.length > 0) {
  const lines = violations.map((v) => `- ${v.hit.join('、')} → openspec/specs/${v.spec}/spec.md`)
  console.error(
    `本次会话改动了受 spec 约束的代码，但未同步对应规范文件：\n${lines.join('\n')}\n` +
      '请先更新对应 spec（小改直接编辑，大改经 /openspec-propose 立提案），再收尾；' +
      '若确认本次改动不涉及规范变化，向用户说明后再次结束即可放行。',
  )
  process.exit(2)
}

process.exit(0)
