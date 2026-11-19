import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'

// Snapshot only the Vite entry and flat, typed build assets. No directory fallback,
// source maps, configuration files, symlinks, or request-controlled filesystem reads.
/** 启动时只加载允许分发的入口及构建资源，按内存清单响应请求。 */
export function staticSite(root: string) {
  const files = new Map<string, { body: Buffer; type: string }>()
  const mime: Record<string, string> = { js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml', woff2: 'font/woff2' }
  /** 只将普通文件装入内存，遇到符号链接或目录中止加载。 */
  const add = (url: string, path: string, type: string) => {
    const stat = lstatSync(path)
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('静态构建不能包含链接或目录')
    files.set(url, { body: readFileSync(path), type })
  }
  add('/index.html', join(root, 'index.html'), 'text/html; charset=utf-8')
  const assets = join(root, 'assets')
  if (lstatSync(assets).isSymbolicLink()) throw new Error('静态资源目录不能为链接')
  for (const name of readdirSync(assets)) {
    if (name === 'THIRD-PARTY-LICENSES.txt') {
      add('/assets/' + name, join(assets, name), 'text/plain; charset=utf-8')
      continue
    }
    const match = /^[a-zA-Z0-9_-]+\.([a-z0-9]+)$/.exec(name)
    if (match && mime[match[1]]) add('/assets/' + name, join(assets, name), mime[match[1]])
  }
  return /* 仅处理命中清单的 GET 或 HEAD 请求，并为静态资源设置安全响应头。 */ (req: IncomingMessage, res: ServerResponse, path: string): boolean => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return false
    const file = files.get(path === '/' ? '/index.html' : path)
    if (!file) return false
    res.setHeader('Content-Type', file.type)
    res.setHeader('Content-Length', file.body.length)
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Referrer-Policy', 'same-origin')
    res.end(req.method === 'HEAD' ? undefined : file.body)
    return true
  }
}
