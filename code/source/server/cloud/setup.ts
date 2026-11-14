import { mkdir, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { passwordHash, digest, token } from '../auth.ts'

const origin =
  process.argv.find((v) => v.startsWith('--origin='))?.slice(9) ?? ''
const environment =
  process.argv.find((v) => v.startsWith('--env='))?.slice(6) ?? ''
if (
  !/^https:\/\/[^/]+$/.test(origin) ||
  !/^[a-zA-Z0-9_-]{3,100}$/.test(environment)
)
  throw Error('需要 --origin=https://正式域名 --env=明确的云环境ID。')
const folder = fileURLToPath(new URL('../../user-data/', import.meta.url))
await mkdir(folder, { recursive: true })
const password = token(),
  bytes = randomBytes(20),
  alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const bits = [...bytes].map((b) => b.toString(2).padStart(8, '0')).join('')
const secret = (bits.match(/.{5}/g) ?? [])
  .map((b) => alphabet[parseInt(b, 2)])
  .join('')
const recovery = Array.from({ length: 8 }, token)
const env = {
  PUBLIC_ORIGIN: origin,
  CLOUDBASE_ENV_ID: environment,
  ADMIN_USER: 'admin',
  ADMIN_PASSWORD_HASH: await passwordHash(password),
  ADMIN_TOTP_SECRET: secret,
  ADMIN_RECOVERY_HASHES: recovery.map(digest).join(','),
  PORT: '9000',
}
await writeFile(
  join(folder, 'cloud-admin-private.json'),
  JSON.stringify(
    {
      environment: env,
      login: {
        user: 'admin',
        password,
        authenticatorUri: `otpauth://totp/JX%20TOOLS:admin?secret=${secret}&issuer=JX%20TOOLS`,
        recoveryCodes: recovery,
      },
      instructions:
        '仅本机保管。先将验证器密钥导入自己的验证器并保存恢复码，再配置云端密文环境变量；不要上传到仓库、静态托管或聊天。恢复码每个只能使用一次。',
    },
    null,
    2,
  ),
  { flag: 'wx', mode: 0o600 },
)
process.stdout.write(
  '正式管理员材料已生成在 user-data/cloud-admin-private.json；未打印任何密码或密钥，未更改云端配置。\n',
)
