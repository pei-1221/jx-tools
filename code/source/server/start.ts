import { readFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { createSupportServer } from './app.ts'

const folder = fileURLToPath(new URL('../user-data/', import.meta.url))
await mkdir(folder, { recursive: true })
const parsed: unknown = JSON.parse(
  await readFile(join(folder, 'admin-config.json'), 'utf8'),
)
if (!parsed || typeof parsed !== 'object') throw Error('管理员配置无效。')
const config = parsed as Record<string, unknown>
if (
  typeof config.adminUser !== 'string' ||
  typeof config.passwordHash !== 'string' ||
  typeof config.origin !== 'string'
)
  throw Error('管理员配置缺少必要字段。')
const origin = process.env.PUBLIC_ORIGIN || config.origin
const port = Number(process.env.PORT || config.port || 4399)
const host =
  process.env.HOST ||
  (typeof config.host === 'string' ? config.host : '127.0.0.1')
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw Error('端口无效。')
const { server } = createSupportServer({
  origin,
  adminUser: config.adminUser,
  passwordHash: config.passwordHash,
  otpSecret:
    typeof config.otpSecret === 'string' ? config.otpSecret : undefined,
  recoveryHashes:
    Array.isArray(config.recoveryHashes) &&
    config.recoveryHashes.every((v) => typeof v === 'string')
      ? (config.recoveryHashes as string[])
      : undefined,
  dbPath: join(folder, 'support.sqlite'),
  distPath: fileURLToPath(new URL('../dist/', import.meta.url)),
})
server.listen(port, host, () =>
  process.stdout.write(`JX TOOLS 管理服务：${origin}/#/admin\n`),
)
function stop() {
  server.close()
  server.closeIdleConnections()
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
