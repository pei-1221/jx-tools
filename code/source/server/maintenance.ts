import { backup, DatabaseSync } from 'node:sqlite'
import { mkdir, readFile, writeFile, rename, chmod } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { passwordHash, token } from './auth.ts'

const folder = fileURLToPath(new URL('../user-data/', import.meta.url))
const operation = process.argv[2]
if (operation === 'backup') {
  const directory = join(folder, 'backups')
  await mkdir(directory, { recursive: true })
  const target = join(
    directory,
    'support-' + new Date().toISOString().replaceAll(':', '-') + '.sqlite',
  )
  const source = new DatabaseSync(join(folder, 'support.sqlite'), {
    readOnly: true,
  })
  try {
    await backup(source, target)
    await chmod(target, 0o600)
  } finally {
    source.close()
  }
  const verify = new DatabaseSync(target, { readOnly: true })
  try {
    if (verify.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok')
      throw Error('备份校验未通过，请保留原数据库。')
  } finally {
    verify.close()
  }
  process.stdout.write(
    '数据库快照已生成并校验：' +
      target +
      '\n备份包含用户反馈，请妥善保管，不要上传代码仓库。\n',
  )
} else if (
  operation === 'reset-password' &&
  process.argv.includes('--confirm')
) {
  const path = join(folder, 'admin-config.json')
  const config = JSON.parse(await readFile(path, 'utf8')) as Record<
    string,
    unknown
  >
  if (typeof config.adminUser !== 'string' || typeof config.origin !== 'string')
    throw Error('配置无效。')
  const password = token()
  const temporary = join(folder, 'admin-config-' + token() + '.tmp')
  await writeFile(
    temporary,
    JSON.stringify(
      { ...config, passwordHash: await passwordHash(password) },
      null,
      2,
    ),
    { flag: 'wx', mode: 0o600 },
  )
  await rename(temporary, path)
  await writeFile(
    join(folder, '管理员登录信息.txt'),
    `JX TOOLS 管理员登录信息\n地址：${config.origin}/#/admin\n账号：${config.adminUser}\n密码：${password}\n仅供本机保管。立即重启服务使新密码生效并清除旧会话。\n`,
    { mode: 0o600 },
  )
  process.stdout.write(
    '密码已更新，未打印密码。请重启后台服务，并查看 user-data/管理员登录信息.txt。\n',
  )
} else {
  throw Error(
    '使用 backup 创建数据库快照，或 reset-password --confirm 轮换管理员密码；后者需要重启服务。',
  )
}
