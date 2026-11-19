import { lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'

// Snapshot only the Vite entry and flat, typed build assets. No directory fallback,
// source maps, configuration files, symlinks, or request-controlled filesystem reads.
export function staticSite(root: string) {
  const files = new Map<string, { body: Buffer; type: string }>()
  const mime: Record<string, string> = { js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml', woff2: 'font/woff2' }
  const add = (url: string, path: string, type: string) => {
    const stat = lstatSync(path)
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('静态构建不能包含链接或目录')
    files.set(url, { body: readFileSync(path), type })
  }
  add('/index.html', join(root, 'index.html'), 'text/html; charset=utf-8')
  const assets = join(root, 'assets')
  if (lstatSync(assets).isSymbolicLink()) throw new Error('静态资源目录不能为链接')
  for (const name of readdirSync(assets)) {
    const match = /^[a-zA-Z0-9_-]+\.([a-z0-9]+)$/.exec(name)
    if (match && mime[match[1]]) add('/assets/' + name, join(assets, name), mime[match[1]])
  }
  return (req: IncomingMessage, res: ServerResponse, path: string): boolean => {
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
