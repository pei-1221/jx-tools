import { access, readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const appLock = JSON.parse(await readFile(path.join(root, 'package-lock.json'), 'utf8'))

/** 嵌套安装可能采用不同目录，只有包名、版本和锁定的完整性哈希均一致才复用已安装的上游原文。 */
export async function runtimeLicenses(lockPath) {
  const lock = JSON.parse(await readFile(lockPath, 'utf8'))
  const parts = ['JX TOOLS · Node.js 运行依赖与第三方声明']
  const seen = new Set()
  for (const [key, info] of Object.entries(lock.packages)) {
    if (!key || info.dev) continue
    const name = key.split('node_modules/').at(-1)
    const id = name + '@' + info.version
    if (seen.has(id)) continue
    seen.add(id)
    const installed = Object.entries(appLock.packages).find(
      /* 云函数与主程序可能把同一版本提升到不同层级；同时核对完整性值。 */
      ([folder, entry]) => folder.split('node_modules/').at(-1) === name &&
        entry.version === info.version && entry.integrity === info.integrity
    )
    // 云函数单独安装时优先使用其锁文件旁的实际目录。常规 CI 只安装主工程，允许复用哈希完全相同的包。
    let dir = path.join(path.dirname(lockPath), key)
    try {
      await access(path.join(dir, 'package.json'))
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      if (!installed) throw Error('缺少锁定的运行依赖，请在云函数目录执行 npm ci：' + id, { cause: error })
      dir = path.join(root, installed[0])
    }
    const manifest = JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8'))
    if (manifest.name !== name || manifest.version !== info.version) throw Error('已安装版本与锁文件不一致：' + id)
    const documents = await noticeFiles(dir)
    if (!documents.size && ['agent-base', 'http-proxy-agent', 'https-proxy-agent'].includes(name)) {
      const readme = await readFile(path.join(dir, 'README.md'), 'utf8')
      const start = readme.indexOf('(The MIT License)')
      if (start < 0 || !readme.slice(start).includes('Permission is hereby granted')) throw Error('README 中缺失授权正文：' + id)
      documents.add(readme.slice(start).split(/\n\[/, 1)[0].trim())
    }
    if (id === 'tr46@0.0.3') {
      // 该 npm 包只声明 MIT，补入维护者发布的许可证及内置 Unicode 数据使用声明。
      for (const file of ['tr46-MIT.txt', 'Unicode.txt']) documents.add((await readFile(new URL('./license-data/' + file, import.meta.url), 'utf8')).trim())
    }
    if (!documents.size || !info.license || !info.resolved) throw Error('缺少运行依赖授权依据：' + id)
    parts.push('## ' + id + ' (' + info.license + ')\n' + info.resolved + '\n\n' + [...documents].join('\n\n'))
  }
  return parts.join('\n\n') + '\n'
}

/** 收集发布包中版权、许可、NOTICE 与预构建 JS 的附带声明；跳过嵌套依赖，它们按独立包处理。 */
async function noticeFiles(dir) {
  const documents = new Set()
  const entries = (await readdir(dir, { withFileTypes: true })).sort(
    /* 固定遍历顺序，便于两次构建逐字核对。 */ (left, right) => left.name.localeCompare(right.name, 'en'))
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      for (const text of await noticeFiles(file)) documents.add(text)
    } else if (entry.isFile() && /(?:^(?:licen[cs]e|copying|copyright|notice)(?:[-_.]|$)|\.licen[cs]e\.txt$)/i.test(entry.name)) {
      const text = (await readFile(file, 'utf8')).trim()
      if (text) documents.add(text)
    }
  }
  return documents
}
