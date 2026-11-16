import { Store, newAccount } from './store.ts'
import { createApp } from './app.ts'
const origin = process.env.JX_ORIGIN ?? 'http://127.0.0.1:5173'
const secure = origin.startsWith('https://')
if (!secure && !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin)) throw new Error('正式环境必须使用 HTTPS')
const store = new Store(process.env.JX_DATABASE ?? './runtime/admin.sqlite')
if (process.argv.includes('--init-owner')) {
  if (store.list('account').length) throw new Error('已有账号，禁止重复初始化')
  const owner = newAccount(process.env.JX_OWNER_NAME ?? '',process.env.JX_OWNER_PASSWORD ?? '', 'owner', ['attendance','cleaning','statistics','chart'],process.env.JX_OWNER_TOTP_HEX ?? '')
  store.put('account',owner.id,owner); store.audit('server','初始化主管理员',owner.name); store.close()
  console.log('主管理员已初始化。请清除初始化环境变量。')
} else {
  if (!store.list('account').length) throw new Error('请先使用 --init-owner 初始化主管理员')
  const server = createApp(store,{origin,secure,trustProxy:process.env.JX_TRUST_PROXY === '1'})
  server.listen(Number(process.env.JX_PORT ?? 8787), '127.0.0.1', () => console.log('JX 管理服务已启动（仅监听本机）'))
  process.on('SIGTERM',()=>server.close(()=>store.close()))
}
