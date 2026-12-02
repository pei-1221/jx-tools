import { readFile } from 'node:fs/promises'
import { signedSandboxCheckout } from './payment.mjs'

const [order, product] = process.argv.slice(2)
const { JX_SB_APP_ID: appId, JX_SB_PRIVATE_KEY_FILE: privateKeyFile } = process.env
if (!appId || !privateKeyFile) throw Error('请在本机配置沙箱应用 ID 和应用私钥文件路径')
const sandbox = 'https://jianxu-tools-d7ggoxvsq472cd602-1319108781.ap-shanghai.app.tcloudbase.com'
const rawKey = (await readFile(privateKeyFile, 'utf8')).trim()
const privateKey = rawKey.includes('-----BEGIN') ? rawKey
  : '-----BEGIN PRIVATE KEY-----\n' + rawKey.replace(/\s/g, '').match(/.{1,64}/g).join('\n') + '\n-----END PRIVATE KEY-----'
console.log(signedSandboxCheckout(order, product, {appId, privateKey, notifyUrl:sandbox + '/sandbox/alipay/notify'}))
