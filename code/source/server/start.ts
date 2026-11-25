import cloudbase from '@cloudbase/node-sdk'
import { CloudBaseStore, type CloudDatabase } from './cloudbase-store.ts'
import { recordStore, type RecordStore } from './record-store.ts'
import { checkMaintenanceAlerts } from './maintenance.ts'
import { AccountSecurity } from './account-security.ts'
import { mailConfig, mailWorker } from './mail.ts'
import { Store, newAccount } from './store.ts'
import { createApp } from './app.ts'

const origin = process.env.JX_ORIGIN ?? 'http://127.0.0.1:5173'
if (new URL(origin).origin !== origin) throw new Error('JX_ORIGIN 必须为完整源站地址，不含路径或末尾斜杠')
const secure = origin.startsWith('https://')
if (!secure && !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin)) throw new Error('正式环境必须使用 HTTPS')
const publicOrigin = process.env.JX_PUBLIC_ORIGIN
if (publicOrigin && (new URL(publicOrigin).origin !== publicOrigin || !publicOrigin.startsWith('https://'))) throw new Error('JX_PUBLIC_ORIGIN 必须是完整 HTTPS 源站地址')
const key = process.env.JX_DATA_KEY
if (!key) throw new Error('请先配置独立保存的 JX_DATA_KEY')
const backend = process.env.JX_STORAGE ?? 'sqlite'
let store: RecordStore
let local: Store | undefined
if (backend === 'cloudbase') {
  const env = process.env.JX_CLOUDBASE_ENV
  if (!env) throw new Error('缺少 JX_CLOUDBASE_ENV')
  const app = cloudbase.init({ env })
  store = new CloudBaseStore(app.database() as CloudDatabase, key, process.env.JX_ADMIN_COLLECTION)
} else if (backend === 'sqlite') {
  local = new Store(process.env.JX_DATABASE ?? './runtime/admin.sqlite', key)
  local.migrateEncryption()
  store = recordStore(local)
} else throw new Error('JX_STORAGE 只能为 sqlite 或 cloudbase')

if (process.argv.includes('--init-owner')) {
  await store.transaction(/* 仅在账号库为空时写入首个主管理员和初始化审计。 */ async () => {
    if ((await store.list('account')).length) throw new Error('已有账号，禁止重复初始化')
    const owner = newAccount(process.env.JX_OWNER_NAME ?? '', process.env.JX_OWNER_PASSWORD ?? '', 'owner', ['attendance', 'cleaning', 'statistics', 'chart'], process.env.JX_OWNER_TOTP_HEX ?? '')
    await store.put('account', owner.id, owner)
    await store.audit('server', '初始化主管理员', owner.name)
  })
  local?.close()
  console.log('主管理员已初始化。请清除初始化环境变量。')
} else {
  if (!(await store.list('account')).length) throw new Error('请先使用 --init-owner 初始化主管理员')
  const config = mailConfig(), worker = mailWorker(store, config)
  const security = new AccountSecurity(store, { origin, mailConfigured: !!config })
  const monitor = setInterval(/* 按分钟检查是否应发出备份或邮件告警。 */ () => {
    void checkMaintenanceAlerts(store, security).catch(/* 记录固定维护检查错误标识，供监控识别本轮故障。 */ () => console.error('MAINTENANCE_CHECK_FAILED'))
  }, 60000)
  monitor.unref()
  const server = createApp(store, { origin, publicOrigin, secure, trustProxy: process.env.JX_TRUST_PROXY === '1', mailConfigured: !!config, staticRoot: process.env.JX_STATIC_ROOT })
  const host = backend === 'cloudbase' ? '0.0.0.0' : '127.0.0.1'
  const port = Number(process.env.JX_PORT ?? process.env.PORT ?? 8787)
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw new Error('监听端口无效')
  server.listen(port, host, /* 记录已开始监听的后台存储类型。 */ () => console.log('JX 管理服务已启动：' + store.backend))
  process.on('SIGTERM', /* 终止时先停邮件与监控，再等待 HTTP 连接关闭。 */ () => { worker.stop(); clearInterval(monitor); server.close(/* 监听器关闭后释放本地数据库连接。 */ () => local?.close()) })
}
