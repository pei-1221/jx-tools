import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import process from 'node:process'

const root = fileURLToPath(new URL('../', import.meta.url))
const originalHash = '4e1e05447668aa1e94366c5516a2bcd8f5fff800cc92b1d0cd7d77703b8618c4'
const guard = "\n  // JX mitigation GHSA-fc5q-39xc-vjpf: repeated extglobs are not supported.\n  if (typeof input === 'string' && /[+*]\\(/.test(input)) throw new Error('JX_GLOB_REPETITION_BLOCKED');\n"
const anchors = ['const parse = (input, options) => {', 'parse.fastpaths = (input, options) => {']
/** 按锁文件核对构建用匹配器的隔离状态，显式指定时才写入修正。 */
export function verifyGlobMitigation(apply = false) {
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'))
  const locations = Object.keys(lock.packages).filter(/* 定位依赖树中每一处实际安装的匹配器。 */ p => /(?:^|\/)node_modules\/picomatch$/.test(p))
  if (!locations.length) throw Error('picomatch dependency missing; review mitigation policy')
  for (const location of locations) {
    const directory = path.join(root, location)
    if (JSON.parse(fs.readFileSync(path.join(directory, 'package.json'), 'utf8')).version !== '4.0.7')
      throw Error('picomatch changed; review advisory and remove or update mitigation')
    const file = path.join(directory, 'lib/parse.js')
    const actual = fs.readFileSync(file, 'utf8')
    let original = actual
    for (const anchor of anchors) original = original.replace(anchor + guard, anchor)
    if (createHash('sha256').update(original).digest('hex') !== originalHash) throw Error('Unrecognized picomatch parser bytes')
    let patched = original
    for (const anchor of anchors) patched = patched.replace(anchor, anchor + guard)
    if (actual !== patched) {
      if (!apply || actual !== original) throw Error('picomatch mitigation absent or incomplete')
      fs.writeFileSync(file, patched)
    }
  }
  return locations
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const locations = verifyGlobMitigation(!process.argv.includes('--check'))
  process.stdout.write(`Verified repeated-extglob isolation in ${locations.length} picomatch installation(s).\n`)
}
