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
html = html.replace(script, () => `<script type="module">import "data:text/javascript;base64,${encoded}"</script>`)
  .replace(style, () => `<style>\n${stylesheet}\n</style>`)
if (/(?:src|href)="\.\/assets\//.test(html)) throw Error('External asset remains')
await fs.writeFile(new URL('../../jx-v41-offline.html', root), html)
process.stdout.write('Built standalone V41 HTML with inline worker.\n')
