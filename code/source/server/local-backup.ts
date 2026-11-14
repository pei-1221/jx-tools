import { backup, DatabaseSync } from 'node:sqlite'
import { mkdir, readFile, writeFile, chmod, stat } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import { join } from 'node:path'

export async function backupLocalDatabases(folder: string) {
  const target = join(
    folder,
    'backups',
    new Date().toISOString().replaceAll(':', '-') + '-' + randomUUID(),
  )
  await mkdir(target, { recursive: true, mode: 0o700 })
  const files: { name: string; sha256: string; at: string }[] = []
  for (const name of ['support.sqlite', 'support.sqlite.operations']) {
    const sourcePath = join(folder, name)
    try {
      await stat(sourcePath)
    } catch (e) {
      if (
        name.endsWith('.operations') &&
        (e as NodeJS.ErrnoException).code === 'ENOENT'
      )
        continue
      throw e
    }
    const destination = join(target, name),
      source = new DatabaseSync(sourcePath, { readOnly: true })
    try {
      await backup(source, destination)
      await chmod(destination, 0o600)
    } finally {
      source.close()
    }
    const verify = new DatabaseSync(destination, { readOnly: true })
    try {
      if (verify.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok')
        throw Error('备份校验未通过。')
    } finally {
      verify.close()
    }
    files.push({
      name,
      sha256: createHash('sha256')
        .update(await readFile(destination))
        .digest('hex'),
      at: new Date().toISOString(),
    })
  }
  await writeFile(
    join(target, 'manifest.json'),
    JSON.stringify(
      {
        format: 'jx-admin-local-backup-v2',
        files,
        note: '每个SQLite文件为独立一致快照；跨文件同一时点恢复要求备份前停服。配置密钥需单独安全保存。',
      },
      null,
      2,
    ),
    { flag: 'wx', mode: 0o600 },
  )
  return target
}
