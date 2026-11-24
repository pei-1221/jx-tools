import process from 'node:process'
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { runtimeLicenses } from './runtime-licenses.mjs'

const root = new URL('../', import.meta.url)
const admin = process.argv.includes('--admin')
const output = new URL(admin ? 'dist-admin/' : process.argv.includes('--guide-trial') ? 'test-results/guide-trial/' : 'dist/', root)
const notice = new URL('assets/THIRD-PARTY-LICENSES.txt', output)
const marker = '\n\n# JX TOOLS · 内联代码和样式随附声明'
const primary = (await readFile(notice, 'utf8')).split(marker)[0].trimEnd()
if (!admin && (!primary.includes('## xlsx - ') || !primary.includes('SheetJS LLC'))) throw Error('构建未记录 SheetJS 和授权文本')
const parts = [primary + marker]
const extras = [
  ['fflate · 内联 Worker', 'fflate/LICENSE'],
  ['Tailwind CSS · 样式', 'tailwindcss/LICENSE'],
  ['Vite · 模块预加载辅助代码', 'vite/LICENSE.md'],
  ['CloudBase · 浏览器 SDK 随附声明', '@cloudbase/js-sdk/dist/index.esm.js.LICENSE.txt'],
  ['regenerator-runtime · CloudBase 预构建代码', 'regenerator-runtime/LICENSE'],
  ['BSON · 内置 Base64', 'bson/vendor/base64/LICENSE-MIT.txt'],
  ['BSON · 内置文本编码', 'bson/vendor/text-encoding/LICENSE.md'],
]
for (const [label, file] of extras) {
  if (admin && !['tailwindcss/LICENSE', 'vite/LICENSE.md'].includes(file)) continue
  const text = await readFile(new URL('node_modules/' + file, root), 'utf8')
  if (!text.trim()) throw Error('第三方声明为空：' + file)
  const license = file === 'vite/LICENSE.md' ? text.split('# Licenses of bundled dependencies')[0] : text
  parts.push('## ' + label + '\n\n' + license.trim())
}
if (!admin) parts.push('SheetJS Community Edition -- https://sheetjs.com/\nCopyright (C) 2012-present   SheetJS LLC\n适用 Apache License 2.0，完整文本及权利声明见上方 xlsx 条目。')
await writeFile(notice, parts.join('\n\n') + '\n')
await writeFile(new URL('SERVER-THIRD-PARTY-LICENSES.txt', output),
  await runtimeLicenses(fileURLToPath(new URL('package-lock.json', root))))
