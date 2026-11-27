import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import cloudbase from '@cloudbase/node-sdk'
import { CloudBaseStore, type CloudDatabase } from '../cloudbase-store.ts'
import { mailConfig, sendMail } from '../ses.ts'
import { EmailAccounts } from './service.ts'
import { accountHttp } from './http.ts'
import { closedPreview } from './build-policy.ts'

/** 正式环境独立启动用户账号 HTTP 服务，邮件密钥、协议正文与数据密钥仅在服务端配置。 */
const env = process.env
const origin = env.JX_ACCOUNT_ORIGIN ?? ''
const secret = env.JX_ACCOUNT_SECRET ?? '', dataKey = env.JX_ACCOUNT_DATA_KEY ?? ''
const version = closedPreview?.version ?? env.JX_ACCOUNT_LEGAL_VERSION ?? ''
const mail = mailConfig(env)
if (!origin.startsWith('https://') || !env.JX_ACCOUNT_CLOUD_ENV || !mail || !version || secret === dataKey) throw Error('请配置独立的账号数据库、邮件、协议版本与密钥。')
if (closedPreview && (mail.region !== 'ap-hongkong' || mail.from !== 'login@notify.jianxutools.cn' || mail.templateId !== 237757)) {
  throw Error('封闭验收需要已确认的香港登录发信配置。')
}
const terms = await readFile(closedPreview ? new URL('../../legal/terms.md', import.meta.url) : env.JX_ACCOUNT_TERMS_FILE ?? '', 'utf8')
const privacy = await readFile(closedPreview ? new URL('../../legal/privacy.md', import.meta.url) : env.JX_ACCOUNT_PRIVACY_FILE ?? '', 'utf8')
if ([terms,privacy].some(text => !text.trim() || /审核稿|【待填|正式发布前填写/.test(text))) throw Error('请先配置已定稿的协议正文。')
const db = cloudbase.init({ env:env.JX_ACCOUNT_CLOUD_ENV }).database() as CloudDatabase
const store = new CloudBaseStore(db,dataKey,'jx_public_accounts','user')
const accounts = new EmailAccounts(store,secret,version,async (email,code,purpose) => {
  if (closedPreview && (email !== closedPreview.mailbox || purpose !== 'login')) throw Error('收件人或用途超出封闭验收范围。')
  if (purpose !== 'login') {
    const templateId = Number(env.JX_SES_ACCOUNT_SECURITY_TEMPLATE_ID)
    if (!Number.isSafeInteger(templateId) || templateId < 1) throw Error('请配置已审核的通用账号安全验证码模板。')
    const label = { reset:'重置密码', 'set-password':'设置密码', 'email-old':'确认更换原邮箱', 'email-new':'绑定新邮箱', delete:'注销账号' }[purpose]
    return void await sendMail({...mail,templateId},{to:email,subject:'JX TOOLS '+label+'验证码',message:'你正在进行'+label+'操作。专用验证码为 '+code+'，10 分钟内有效。请勿向他人提供。'})
  }
  await sendMail(mail,{ to:email,subject:'JX TOOLS 登录验证码',message:'你的登录验证码为 ' + code + '，10 分钟内有效。' })
}, Date.now, closedPreview?.mailbox)
// 云托管实例运行时分批巡检，缩容停机期间由下次启动接续。
const cleanupKinds = ['public-otp','public-rate','public-session'] as const
const offsets = { 'public-otp':0, 'public-rate':0, 'public-session':0 }
let cleaning = false
async function cleanExpired() {
  if (cleaning) return
  cleaning = true
  try {
    for (const kind of cleanupKinds) offsets[kind] = await store.cleanAccountPage(kind,offsets[kind],Date.now())
  } catch { console.error('账号临时记录清理未完成，将在下次巡检重试。') }
  finally { cleaning = false }
}
setInterval(() => { void cleanExpired() }, 60_000).unref()
void cleanExpired()
const handler = accountHttp(accounts, origin, { terms, privacy }, env.JX_MEMBERSHIP_PREVIEW === '1')
const port = Number(env.PORT ?? 9000)
createServer((req,res) => { void handler(req,res) }).listen(port,'0.0.0.0')
