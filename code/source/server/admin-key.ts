import { randomBytes } from 'node:crypto'
import { base32 } from './account-security.ts'
const bytes=randomBytes(20)
console.log('仅在可信终端运行；不要提交或发送输出。')
console.log('JX_OWNER_TOTP_HEX='+bytes.toString('hex'))
console.log('验证器手动设置密钥：'+base32(bytes.toString('hex')))
console.log('验证器参数：基于时间，6位数字，30秒周期。')
