import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { Plugin } from 'vite'

/** 独立生成只读页面，不将可能内联环境变量的主页面和应用包带入缓存。 */
export function offlineShell(): Plugin {
  return {
    name: 'ouonnki-offline-shell',
    apply: 'build',
    generateBundle(_, bundle) {
      const page = readFileSync(new URL('../src/offline/shell.html', import.meta.url), 'utf8')
      const worker = readFileSync(new URL('../src/offline/sw.js', import.meta.url), 'utf8')
      const revision = createHash('sha256')
        .update(page)
        .update(worker)
        .update(JSON.stringify(Object.keys(bundle).sort()))
        .digest('hex')
        .slice(0, 20)
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: `const REVISION = ${JSON.stringify(revision)};\nconst OFFLINE_PAGE = ${JSON.stringify(page)};\n${worker}`,
      })
    },
  }
}
