import { TextDecoder } from 'node:util'
import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { argv } from 'node:process'
import { gunzipSync } from 'node:zlib'
import { unzipSync } from 'fflate'

const [, , approvedZip, target = new URL('../dist/index.html', import.meta.url)] = argv
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const tagFor = data => '<script type="application/json" id="jx-published-help">' + data + '</script>'
let source
if (approvedZip) {
  const buffer = await readFile(approvedZip)
  const allowed = ['6ba678fd675e333d4cf231cd35623fd2ebb77698ac9a3db91c94dd7047bdf7b2',
    '008e373a983ef21e8d598c14f1c7b9f9875c36c56e7881c0190bc06c237dbe44']
  if (!allowed.includes(hash(buffer))) throw Error('Windows 原包的 SHA-256 与验收记录不符')
  const files = unzipSync(buffer, {filter: entry => entry.name === 'dist/index.html'})
  source = new TextDecoder().decode(files['dist/index.html'])
} else {
  const archive = await readFile(new URL('./resources/published-help.json.gz', import.meta.url))
  source = tagFor(gunzipSync(archive).toString('utf8'))
}
const pattern = /<script type="application\/json" id="jx-published-help">([\s\S]*?)<\/script>/g
const matches = [...source.matchAll(pattern)]
if (matches.length !== 1 || hash(matches[0][1]) !== 'd6c3edbd16ff3609ba0c4d940df28792ca61360c6e45a9bf4777296856d21594') {
  throw Error('考勤帮助正文或配图指纹不符')
}
const tag = matches[0][0]
const html = await readFile(target, 'utf8')
const embedded = [...html.matchAll(/<script\b[^>]*\bid=["']jx-published-help["'][^>]*>[\s\S]*?<\/script>/gi)]
if (embedded.length) {
  if (embedded.length !== 1 || embedded[0][0] !== tag) throw Error('目标页面的考勤帮助与验收版不同')
} else {
  if (html.split('</head>').length !== 2) throw Error('找不到唯一的页面头部')
  await writeFile(target, html.replace('</head>', () => tag + '\n</head>'))
}
