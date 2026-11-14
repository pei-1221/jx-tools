import { fileURLToPath } from 'node:url'
import { createSupportServer } from '../app.ts'
import { CloudSupportStore } from '../cloud-support.ts'
import { cloudDocuments } from './documents.ts'

const env = process.env.CLOUDBASE_ENV_ID ?? '',
  origin = process.env.PUBLIC_ORIGIN ?? '',
  user = process.env.ADMIN_USER ?? '',
  hash = process.env.ADMIN_PASSWORD_HASH ?? '',
  otpSecret = process.env.ADMIN_TOTP_SECRET ?? ''
if (
  !origin.startsWith('https://') ||
  !user ||
  !/^[A-Z2-7]{32,128}$/.test(otpSecret)
)
  throw Error('正式云服务必须配置 HTTPS 来源、管理员账号及验证器密钥。')
const port = Number(process.env.PORT ?? 9000)
if (!Number.isSafeInteger(port) || port < 1 || port > 65535)
  throw Error('PORT 无效。')
const recoveryHashes = (process.env.ADMIN_RECOVERY_HASHES ?? '')
  .split(',')
  .filter(Boolean)
if (
  recoveryHashes.length < 2 ||
  recoveryHashes.some((s) => !/^[a-f0-9]{64}$/.test(s))
)
  throw Error('正式云服务必须配置至少两个恢复码散列。')
const documents = cloudDocuments(env)
const proxyHeader = process.env.TRUSTED_CLIENT_IP_HEADER
if (
  process.env.CLOUDBASE_GATEWAY_VERIFIED !== 'true' ||
  !['x-original-forwarded-for', 'x-forwarded-for'].includes(proxyHeader ?? '')
)
  throw Error(
    '需先核验网关覆盖真实客户端IP、保留Host并关闭直连入口，再启用正式服务。',
  )
const marker = await documents.get('schema')
if (marker?.version !== 1)
  throw Error('云数据库尚未完成私有集合和索引初始化；拒绝用临时文件替代。')
const { server } = createSupportServer(
  {
    origin,
    adminUser: user,
    passwordHash: hash,
    otpSecret,
    recoveryHashes,
    trustedClientIpHeader: proxyHeader as
      'x-original-forwarded-for' | 'x-forwarded-for',
    dbPath: ':memory:',
    distPath: fileURLToPath(new URL('../../dist/', import.meta.url)),
  },
  { store: new CloudSupportStore(documents), documents },
)
server.listen(port, '0.0.0.0', () =>
  process.stdout.write('JX 运营服务已启动。\n'),
)
function stop() {
  server.close()
  server.closeIdleConnections()
}
process.on('SIGTERM', stop)
process.on('SIGINT', stop)
