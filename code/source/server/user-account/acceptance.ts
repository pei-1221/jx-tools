import { localGuides } from '../guide/local.ts'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, existsSync, createReadStream, statSync } from 'node:fs'
import { resolve, join, extname, sep } from 'node:path'
import { Store } from '../store.ts'
import { recordStore } from '../record-store.ts'
import { EmailAccounts } from './service.ts'
import { accountHttp } from './http.ts'

/** 专用本机验收入口。仅监听回环地址，只接受示例邮箱，验证码交给本机终端。 */
const root = resolve(process.argv[2] ?? 'dist'), state = resolve(process.argv[3] ?? 'account-trial-data')
const docs = resolve(process.argv[4] ?? 'docs/account')
const port = Number(process.env.JX_TRIAL_PORT ?? 5186), origin = 'http://127.0.0.1:' + port
mkdirSync(state,{recursive:true,mode:0o700})
const keyFile = join(state,'local.key')
if (!existsSync(keyFile)) writeFileSync(keyFile,randomBytes(32).toString('hex'),{mode:0o600,flag:'wx'})
const secret = readFileSync(keyFile,'utf8')
const db = new Store(join(state,'accounts.sqlite'), secret)
const accounts = new EmailAccounts(recordStore(db),secret,'trial-20261125', async (email,code) => {
  if (!/^[a-z0-9._+-]+@example\.test$/.test(email)) throw Error('仅支持示例邮箱。')
  console.log('本机测试验证码', email, code)
})
const api = accountHttp(accounts,origin,{
  terms:readFileSync(join(docs,'user-agreement-draft.md'),'utf8'), privacy:readFileSync(join(docs,'privacy-policy-draft.md'),'utf8')
},true,true)
const mime: Record<string,string> = { '.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.txt':'text/plain' }
const guidePassword=randomBytes(9).toString('hex')
const guides=localGuides(state,origin,root,guidePassword)
createServer((req,res) => {
  if (req.headers.host !== '127.0.0.1:' + port) { res.writeHead(403).end(); return }
  const url = new URL(req.url ?? '/',origin)
  if(url.pathname.startsWith('/api/guide/')) { void guides(req,res,url);return }
  if (url.pathname.startsWith('/api/account/')) { void api(req,res); return }
  const file = resolve(root,'.' + (url.pathname === '/' ? '/index.html' : url.pathname))
  if (req.method !== 'GET' || !file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end(); return }
  res.writeHead(200,{'Content-Type':mime[extname(file)] ?? 'application/octet-stream','Cache-Control':'no-store'})
  createReadStream(file).pipe(res)
}).on('error', (error: NodeJS.ErrnoException) => {
  console.error(error.code === 'EADDRINUSE' ? '端口 ' + port + ' 已被占用。请先关闭已打开的验收窗口，再重新启动。' : '本机服务启动失败：' + error.message)
  process.exitCode = 1
}).listen(port,'127.0.0.1', () => {
  const url = origin + '/#/cleaning'
  console.log('使用指南本机后台',origin+'/#/help-admin','账号 editor，密码',guidePassword)
  console.log('本机验收：',url,'  使用 a@example.test 或 b@example.test。验证码显示在此窗口。')
  // 核实服务已监听后再打开浏览器；终端保留地址，方便手动打开。
  if (process.platform === 'win32' && process.argv[5] === '--open-browser' && process.env.SystemRoot) {
    const browser = spawn(join(process.env.SystemRoot,'explorer.exe'), [url], { stdio:'ignore', detached:true })
    browser.on('error', () => console.error('请复制上方本机地址，在浏览器中打开。'))
    browser.unref()
  }
})
