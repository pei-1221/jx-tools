import {createServer} from 'node:http'
import {readFile, writeFile, mkdir} from 'node:fs/promises'
import {homedir} from 'node:os'
import path from 'node:path'
import {Store} from '../../server/store.ts'
import {recordStore} from '../../server/record-store.ts'
import {EmailAccounts} from '../../server/user-account/service.ts'
import {memberAction} from '../../server/user-account/membership.ts'
import {checkout, notificationHandler} from './payment.mjs'

const e = process.env
const missing = ['JX_SB_APP_ID','JX_SB_SELLER_ID','JX_SB_PRIVATE_KEY_FILE','JX_SB_ALIPAY_PUBLIC_KEY_FILE',
  'JX_SB_NOTIFY_URL','JX_SB_ACCOUNT_SECRET'].filter(k => !e[k])
if (missing.length) throw Error('需要在测试机配置：' + missing.join('、'))
const notify = new URL(e.JX_SB_NOTIFY_URL)
if (notify.protocol !== 'https:' || notify.pathname !== '/sandbox/alipay/notify' || notify.search || notify.hash)
  throw Error('请提供对应沙箱通知路径的 HTTPS 地址')
const config = {appId:e.JX_SB_APP_ID, sellerId:e.JX_SB_SELLER_ID, notifyUrl:notify.href,
  privateKey:await readFile(e.JX_SB_PRIVATE_KEY_FILE), alipayPublicKey:await readFile(e.JX_SB_ALIPAY_PUBLIC_KEY_FILE)}
const dir = path.join(homedir(), '.jx-alipay-sandbox')
await mkdir(dir,{recursive:true,mode:0o700})
const db = new Store(path.join(dir, 'trial.sqlite'))
const store = recordStore(db)
const [action = 'listen', product = 'cleaning-month'] = process.argv.slice(2)
if (action === 'listen') {
  const server = createServer(notificationHandler(store, config))
  server.listen(19845, '127.0.0.1', () => console.log('沙箱通知接收器 127.0.0.1:19845/sandbox/alipay/notify'))
} else {
  try {
    // 本机专用验收账号，使用现有账号服务的验证码登录；该登录过程不对网络开放。
    let otp
    const accounts = new EmailAccounts(store,e.JX_SB_ACCOUNT_SECRET,'sandbox-v1',async (_mail,code) => {otp=code})
    const mail='payment-sandbox@example.test'
    if (!['checkout','status'].includes(action)) throw Error('请选择 listen、checkout 或 status')
    const sessionFile = path.join(dir, 'local-session')
    let token = ''
    try { token = await readFile(sessionFile, 'utf8') } catch (err) { if (err.code !== 'ENOENT') throw err }
    if (!token || !await accounts.session(token)) {
      const {challenge} = await accounts.send(mail,'sandbox-v1','local')
      token = (await accounts.verify(mail,challenge,otp,'sandbox-v1','',true)).token
      await writeFile(sessionFile, token, {mode:0o600})
    }
    if (action === 'checkout') console.log((await checkout(accounts,token,product,config)).url)
    else console.log(await accounts.withMember(token,(db,owner,time)=>memberAction(db,owner,time,'membership')))
  } finally {db.db.close()}
}
