#!/usr/bin/env node
/**
 * 交互式生成 ADMIN_PASSWORD_HASH（pbkdf2$<iter>$<salt>$<hash>）。
 *
 * 用法：node scripts/generate-admin-hash.mjs
 * 管道用法：printf '<密码>\n<密码>\n' | node scripts/generate-admin-hash.mjs
 * 依赖 packages/persistence-core 的构建产物（先 pnpm build）。
 */

import { existsSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import * as readline from 'node:readline/promises'
import { fileURLToPath } from 'node:url'

const distEntry = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../packages/persistence-core/dist/index.js',
)

if (!existsSync(distEntry)) {
  console.error('未找到 packages/persistence-core/dist/index.js，请先运行 pnpm build')
  process.exit(1)
}

const { hashPassword, verifyPassword } = await import(distEntry)

/** 管道输入：一次读全，按行消费；TTY：逐行隐藏读取 */
const pipedLines = process.stdin.isTTY ? null : await readAllStdin()
let pipedIndex = 0

async function readAllStdin() {
  const chunks = []
  await new Promise(resolve => {
    process.stdin.on('data', chunk => chunks.push(chunk))
    process.stdin.on('end', resolve)
    process.stdin.resume()
  })
  return Buffer.concat(chunks).toString('utf-8').split(/\r?\n/)
}

/** 隐藏式读取一行：TTY 下逐字符回显星号，避免明文留在终端 */
async function readHiddenLine(prompt) {
  if (pipedLines) {
    return pipedLines[pipedIndex++] ?? ''
  }
  process.stdout.write(prompt)
  const stdin = process.stdin
  const chars = []
  return new Promise(resolve => {
    const onData = chunk => {
      for (const char of chunk.toString()) {
        if (char === '\r' || char === '\n') {
          stdin.removeListener('data', onData)
          stdin.pause()
          process.stdout.write('\n')
          resolve(chars.join(''))
          return
        }
        if (char === '\u0003') {
          process.stdout.write('\n')
          process.exit(130)
        }
        if (char === '\u007f' || char === '\b') {
          chars.pop()
          process.stdout.write('\b \b')
          continue
        }
        chars.push(char)
        process.stdout.write('*')
      }
    }
    stdin.setRawMode(true)
    stdin.resume()
    stdin.on('data', onData)
  })
}

const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
try {
  const password = await readHiddenLine('设置管理员登录密码: ')
  if (password.length < 8) {
    console.error('密码至少 8 个字符')
    process.exit(1)
  }
  const confirm = await readHiddenLine('再次输入确认: ')
  if (confirm !== password) {
    console.error('两次输入不一致')
    process.exit(1)
  }

  const encoded = await hashPassword(password)
  const verify = await verifyPassword(password, encoded)
  if (!verify.valid) {
    console.error('生成的哈希未通过校验，请重试')
    process.exit(1)
  }

  console.log('\nADMIN_PASSWORD_HASH（写入部署环境变量，勿提交到仓库）:\n')
  console.log(encoded)
  console.log('\n同时请设置一个随机 SESSION_SECRET，例如:')
  console.log(`  ${process.execPath} -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`)
} finally {
  rl.close()
}
