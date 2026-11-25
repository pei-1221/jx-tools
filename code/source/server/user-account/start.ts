import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import cloudbase from '@cloudbase/node-sdk'
import { CloudBaseStore, type CloudDatabase } from '../cloudbase-store.ts'
import { mailConfig, sendMail } from '../ses.ts'
import { EmailAccounts } from './service.ts'
import { accountHttp } from './http.ts'

/** 正式环境独立启动用户账号 HTTP 服务，邮件密钥、协议正文与数据密钥仅在服务端配置。 */
const env = process.env
const origin = env.JX_ACCOUNT_ORIGIN ?? ''
const secret = env.JX_ACCOUNT_SECRET ?? '', dataKey = env.JX_ACCOUNT_DATA_KEY ?? ''
const version = env.JX_ACCOUNT_LEGAL_VERSION ?? ''
const mail = mailConfig(env)
if (!origin.startsWith('https://') || !env.JX_ACCOUNT_CLOUD_ENV || !mail || !version || secret === dataKey) throw Error('请配置独立的账号数据库、邮件、协议版本与密钥。')
const terms = await readFile(env.JX_ACCOUNT_TERMS_FILE ?? '', 'utf8')
const privacy = await readFile(env.JX_ACCOUNT_PRIVACY_FILE ?? '', 'utf8')
if ([terms,privacy].some(text => !text.trim() || /审核稿|【待填|正式发布前填写/.test(text))) throw Error('请先配置已定稿的协议正文。')
const db = cloudbase.init({ env:env.JX_ACCOUNT_CLOUD_ENV }).database() as CloudDatabase
const store = new CloudBaseStore(db,dataKey,'jx_public_accounts','user')
const accounts = new EmailAccounts(store,secret,version,async (email,code) => {
  await sendMail(mail,{ to:email,subject:'JX TOOLS 登录验证码',message:'你的登录验证码为 ' + code + '，10 分钟内有效。' })
})
const handler = accountHttp(accounts, origin, { terms, privacy })
const port = Number(env.PORT ?? 9000)
createServer((req,res) => { void handler(req,res) }).listen(port,'0.0.0.0')
