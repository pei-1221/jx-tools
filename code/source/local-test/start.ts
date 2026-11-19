// Local acceptance runner only. Does not alter production authentication or domain calculations.
import { createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { dirname, join, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'
import { Store, newAccount, otp, password, equals, type Account } from '../server/store.ts'
import { createApp } from '../server/app.ts'
import type { IncomingMessage, ServerResponse } from 'node:http'

const root = dirname(fileURLToPath(import.meta.url))
const runtime = join(root, 'runtime')
const dist = join(root, '..', 'dist')
const port = Number(process.env.JX_LOCAL_PORT ?? 5188)
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('本地端口无效')
if (!existsSync(join(dist, 'index.html'))) throw new Error('缺少网页文件，请完整解压测试包')
const origin = `http://127.0.0.1:${port}`
mkdirSync(runtime, {recursive:true, mode:0o700})
const keyFile=join(runtime,'data-key.txt')
if(!existsSync(keyFile))writeFileSync(keyFile,randomBytes(32).toString('hex'),{mode:0o600,flag:'wx'})
const store = new Store(join(runtime, 'test.sqlite'),readFileSync(keyFile,'utf8').trim())
store.migrateEncryption()
const credentials = join(runtime, 'local-account.json')
if (!store.list<Account>('account').length) {
  const pass = randomBytes(18).toString('base64url')
  const secret = randomBytes(20).toString('hex')
  const account = newAccount('local-owner', pass, 'owner', ['attendance','cleaning','statistics','chart'], secret)
  // Create the private credential file first, so a disk failure cannot strand a new account.
  writeFileSync(credentials, JSON.stringify({name:account.name,password:pass,secret}), {mode:0o600})
  store.put('account', account.id, account)
  store.audit('local-test', '初始化隔离测试账号', account.name)
}
if (!existsSync(credentials)) throw new Error('缺少本地测试账号文件。请保留runtime并重新解压一份测试包到新目录。')
const login = JSON.parse(readFileSync(credentials,'utf8')) as {name:string;password:string;secret:string}
const files = new Map<string,string>()
/** 递归登记本地构建目录中的资源，以相对路径供静态服务查找。 */
function scan(path:string, prefix:string) {
  for (const entry of readdirSync(path,{withFileTypes:true})) {
    if (entry.isDirectory()) scan(join(path,entry.name),prefix+'/'+entry.name)
    else if (entry.isFile()) files.set(prefix+'/'+entry.name,join(path,entry.name))
  }
}
scan(dist,''); files.set('/',join(dist,'index.html'))
const server = createApp(store,{origin,secure:false})
const api = server.listeners('request')[0] as (req:IncomingMessage,res:ServerResponse)=>void
server.removeAllListeners('request')
server.on('request',/* 将 API 请求交给本地后台，其余路径只从已登记的静态文件中读取。 */ (req,res)=>{
  const path = new URL(req.url ?? '/', origin).pathname
  if (path.startsWith('/api/')) {api(req,res); return}
  const file = files.get(path)
  if (!file || !['GET','HEAD'].includes(req.method ?? '')) {res.writeHead(404);res.end('Not found');return}
  const types:Record<string,string>={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml'}
  res.writeHead(200,{'Content-Type':types[extname(file)] ?? 'application/octet-stream','X-Content-Type-Options':'nosniff','Cache-Control':'no-store'})
  if (req.method==='HEAD') res.end()
  else createReadStream(file).on('error',/* 文件流读取失败时中止响应，避免把残缺页面作为成功结果。 */ ()=>res.destroy()).pipe(res)
})
/** 仅在测试账号尚未更换验证器时显示测试动态码。 */
function showCode() { const a=store.list<Account>('account').find(/* 按本地测试登录名查找对应的验证器。 */ a=>a.name===login.name); if(a?.totp!==login.secret){console.log('验证器已更换，请使用您绑定的验证器。');return} console.log('当前验证码：'+otp(login.secret)+'（30秒更新；请勿重复使用）') }
server.on('error',/* 监听失败后释放存储并设置失败退出码。 */ error=>{console.error('启动失败：'+error.message+'。若端口被占用，请关闭之前的测试窗口。');store.close();process.exitCode=1})
server.listen(port,'127.0.0.1',/* 服务成功启动后输出前后台地址和本地测试账号提示。 */ ()=>{
  console.log('\nJX TOOLS 本地测试版 · 仅本机访问\n')
  console.log('后台：'+origin+'/#/admin\n前台：'+origin+'/#/attendance')
  const a=store.list<Account>('account').find(/* 按测试登录名找到账号，决定应展示的首次登录提示。 */ a=>a.name===login.name)
  console.log('\n测试账号：'+login.name)
  if(a && equals(password(login.password,a.salt),a.hash))console.log('测试密码：'+login.password)
  else console.log('密码已修改，请使用您设置的新密码。')
  showCode()
  console.log('\n按回车显示最新验证码。保持本窗口打开；结束测试按 Ctrl+C。\n请勿把本窗口、local-test/runtime文件夹发给他人。')
  if (process.stdin.isTTY) createInterface({input:process.stdin,output:process.stdout}).on('line',showCode)
})
process.on('SIGINT',/* 收到退出信号时先关闭现有连接，再退出服务。 */ ()=>{server.closeAllConnections();server.close(/* 监听器关闭后释放本地存储并正常退出。 */ ()=>{store.close();process.exit(0)})})
process.on('SIGTERM',/* 收到终止信号时先关闭连接和监听器。 */ ()=>{server.closeAllConnections();server.close(/* 停止监听后再关闭本地存储并退出进程。 */ ()=>{store.close();process.exit(0)})})
