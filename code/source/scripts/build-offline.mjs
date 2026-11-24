import fs from 'node:fs/promises'
import { execSync } from 'node:child_process'
import { Buffer } from 'node:buffer'
import process from 'node:process'
import { parseArgs } from 'node:util'
import { offlineGuideTags } from './offline-guide-snapshots.mjs'
const { values } = parseArgs({ options: { 'guide-trial': { type: 'boolean' }, 'published-snapshot': { type: 'string' }, 'cleaning-snapshot': { type: 'string' }, 'bundled-cleaning': { type: 'boolean' }, 'start-page': { type: 'string' }, output: { type: 'string' } } })
const root = new URL('../', import.meta.url)
// 使用本次源码生成页面和内联 Worker，避免交付上一次构建的清洗逻辑。
execSync(values['guide-trial'] ? 'node scripts/build-guide-trial.mjs && node scripts/complete-licenses.mjs --guide-trial' : 'npm run build', { cwd: root, stdio: 'inherit' })
const dist = new URL(values['guide-trial'] ? 'test-results/guide-trial/' : 'dist/', root)
let html = await fs.readFile(new URL('index.html', dist), 'utf8')
const script = /<script type="module" crossorigin src="\.\/(assets\/[^"<>]+\.js)"><\/script>/
const style = /<link rel="stylesheet" crossorigin href="\.\/(assets\/[^"<>]+\.css)">/
const js = html.match(script)?.[1], css = html.match(style)?.[1]
if (!js || !css) throw Error('Expected exactly one entry script and style')
const encoded = Buffer.from(await fs.readFile(new URL(js, dist))).toString('base64')
const stylesheet = await fs.readFile(new URL(css, dist), 'utf8')
if (/<\/style\b/i.test(stylesheet)) throw Error('Unsafe stylesheet')
// 把入口脚本按原字节内联；较大的帮助配图使用短 Blob URL 加载，避免 Edge 处理超长 data URL。
html = html.replace(script, /* 还原已构建的模块字节，加载后释放临时对象地址。 */ () => `<script type="module">const bytes=Uint8Array.from(atob("${encoded}"),/* 把解码字符转换为原始字节。 */ c=>c.charCodeAt(0));const entry=URL.createObjectURL(new Blob([bytes],{type:"text/javascript"}));try{await import(entry)}finally{URL.revokeObjectURL(entry)}</script>`)
  .replace(style, /* 保留 CSS 原文及其中的替换符，离线页面无需读取外部文件。 */ () => `<style>\n${stylesheet}\n</style>`)
if (/(?:src|href)="\.\/assets\//.test(html)) throw Error('External asset remains')
// 把同一份第三方声明随离线文件保存；转义后写入惰性模板，许可文本不会被浏览器当作标签。
const notices = await fs.readFile(new URL('assets/THIRD-PARTY-LICENSES.txt', dist), 'utf8')
const escapedNotices = notices.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
html = html.replace('</body>', /* 返回模板以避免许可证中的美元符号触发字符串替换规则。 */ () =>
  '<template id="third-party-licenses"><pre>' + escapedNotices + '</pre></template></body>')
const tags = await offlineGuideTags(values, process.env.VITE_HELP_PUBLIC_URL)
const page = values['guide-trial'] ? 'help-admin' : values['start-page'] ?? (values['published-snapshot'] ? 'help' : '')
if (!['', 'help', 'cleaning', 'attendance', 'help-admin'].includes(page)) throw Error('离线入口无效')
const route = page ? '<script>if(!location.hash)location.replace("#/' + page + '")</script>' : ''
html = html.replace('</head>', /* 在单文件页面插入路由初始化脚本。 */ () => tags + route + '</head>')
await fs.writeFile(values.output ?? new URL('../../jx-v41-offline.html', root), html)
process.stdout.write('Built standalone V41 HTML with inline worker.\n')
