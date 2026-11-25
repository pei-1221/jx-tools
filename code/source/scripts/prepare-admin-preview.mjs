// 将完成检查和构建的文件按允许清单归档，供后台预览部署使用。
import { readFile, readdir, mkdir, writeFile, lstat } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { zipSync, strToU8 } from 'fflate'
import process from 'node:process'

const root = fileURLToPath(new URL('../', import.meta.url))
const output = resolve(root, 'test-results/admin-preview')
const entries = {}
/** 将普通文件的原始字节加入归档；可指定容器内名称，拒绝链接和目录。 */
async function include(source, target = source) {
  const path = join(root, source)
  if (!(await lstat(path)).isFile()) throw Error('Not a regular deployment file: ' + source)
  entries[target] = new Uint8Array(await readFile(path))
}
await include('package.json')
await include('package-lock.json')
await include('.dockerignore')
await include('deploy/admin-cloudbase.Dockerfile', 'Dockerfile')
await include('dist-admin/index.html')
await include('dist-admin/SERVER-THIRD-PARTY-LICENSES.txt')
for (const name of await readdir(join(root, 'server'))) {
  if (/^[a-z-]+\.ts$/.test(name)) await include('server/' + name)
}
for (const name of await readdir(join(root, 'dist-admin/assets'))) {
  if (name !== 'THIRD-PARTY-LICENSES.txt' && !/^[a-zA-Z0-9_-]+\.(js|css|png|jpg|jpeg|webp|svg|woff2)$/.test(name)) throw Error('Unexpected built asset: ' + name)
  await include('dist-admin/assets/' + name)
}
const sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
const workingTreeDirty = !!execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).trim()
const files = Object.entries(entries).map(
  /* 对实际归档字节计算完整性摘要，供上传后的发布清单比对。 */ ([path, bytes]) => ({ path, sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length }))
const manifest = { sourceCommit, workingTreeDirty, createdAt: new Date().toISOString(), files }
entries['deployment-manifest.json'] = strToU8(JSON.stringify(manifest, null, 2) + '\n')
const archive = zipSync(entries, { level: 6 })
await mkdir(output, { recursive: true })
await writeFile(join(output, 'jx-admin-preview.zip'), archive)
await writeFile(join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
await writeFile(join(output, 'SHA256SUMS.txt'), createHash('sha256').update(archive).digest('hex') + '  jx-admin-preview.zip\n')
process.stdout.write(`Prepared ${files.length} allowlisted files in ${join(output, 'jx-admin-preview.zip')}; source dirty: ${workingTreeDirty}\n`)
