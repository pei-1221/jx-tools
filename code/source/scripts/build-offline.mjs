import fs from 'node:fs/promises'
import { Buffer } from 'node:buffer'
import process from 'node:process'
const root = new URL('../', import.meta.url)
const dist = new URL('dist/', root)
let html = await fs.readFile(new URL('index.html', dist), 'utf8')
const script = /<script type="module" crossorigin src="\.\/(assets\/[^"<>]+\.js)"><\/script>/
const style = /<link rel="stylesheet" crossorigin href="\.\/(assets\/[^"<>]+\.css)">/
const js = html.match(script)?.[1], css = html.match(style)?.[1]
if (!js || !css) throw Error('Expected exactly one entry script and style')
const encoded = Buffer.from(await fs.readFile(new URL(js, dist))).toString('base64')
const stylesheet = await fs.readFile(new URL(css, dist), 'utf8')
if (/<\/style\b/i.test(stylesheet)) throw Error('Unsafe stylesheet')
// Real help PNGs make the entry several MB. Importing a multi-MB data: URL
// stalls Edge; keep the bytes inline but give the module a short Blob URL.
// Base64 is safe inside this script element; never interpolate raw bundled JS.
html = html.replace(script, () => `<script type="module">const bytes=Uint8Array.from(atob("${encoded}"),c=>c.charCodeAt(0));const entry=URL.createObjectURL(new Blob([bytes],{type:"text/javascript"}));try{await import(entry)}finally{URL.revokeObjectURL(entry)}</script>`)
  .replace(style, () => `<style>\n${stylesheet}\n</style>`)
if (/(?:src|href)="\.\/assets\//.test(html)) throw Error('External asset remains')
await fs.writeFile(new URL('../../jx-v41-offline.html', root), html)
process.stdout.write('Built standalone V41 HTML with inline worker.\n')
