import { checkMaintenanceAlerts } from './maintenance.ts'
import { AccountSecurity } from './account-security.ts'
import { mailConfig, mailWorker } from './mail.ts'
import { Store, newAccount } from './store.ts'
import { createApp } from './app.ts'
const origin = process.env.JX_ORIGIN ?? 'http://127.0.0.1:5173'
const secure = origin.startsWith('https://')
if (!secure && !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin)) throw new Error('正式环境必须使用 HTTPS')
if(!process.env.JX_DATA_KEY)throw new Error('请先配置独立保存的 JX_DATA_KEY')
const store = new Store(process.env.JX_DATABASE ?? './runtime/admin.sqlite',process.env.JX_DATA_KEY)
store.migrateEncryption()
if (process.argv.includes('--init-owner')) {
  if (store.list('account').length) throw new Error('已有账号，禁止重复初始化')
  const owner = newAccount(process.env.JX_OWNER_NAME ?? '',process.env.JX_OWNER_PASSWORD ?? '', 'owner', ['attendance','cleaning','statistics','chart'],process.env.JX_OWNER_TOTP_HEX ?? '')
  store.put('account',owner.id,owner); store.audit('server','初始化主管理员',owner.name); store.close()
  console.log('主管理员已初始化。请清除初始化环境变量。')
} else {
  if (!store.list('account').length) throw new Error('请先使用 --init-owner 初始化主管理员')
  const config=mailConfig(),worker=mailWorker(store,config)
  const security=new AccountSecurity(store,{origin,mailConfigured:!!config})
  const monitor=setInterval(()=>{try{checkMaintenanceAlerts(store,security)}catch{/* External monitor must detect process and transport failure. */}},60000);monitor.unref()
  const server = createApp(store,{origin,secure,trustProxy:process.env.JX_TRUST_PROXY === '1',mailConfigured:!!config})
  server.listen(Number(process.env.JX_PORT ?? 8787), '127.0.0.1', () => console.log('JX 管理服务已启动（仅监听本机）'))
  process.on('SIGTERM',()=>{worker.stop();clearInterval(monitor);server.close(()=>store.close())})
}
