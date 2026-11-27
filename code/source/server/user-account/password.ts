import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

const parameters = { N: 32768, r: 8, p: 3, maxmem: 48 * 1024 * 1024 }
const dummy = '00'.repeat(16) + ':' + '00'.repeat(32)
let running = 0

/** 新密码按 Unicode 字符计数，保留空格等输入，不做静默截断。 */
export function validPassword(value: unknown): value is string {
  return typeof value === 'string' && Array.from(value).length >= 15 && Array.from(value).length <= 128
}

/** 限制同一实例的并行内存开销，慢哈希一律在数据库事务外执行。 */
async function derive(value: string, salt: string) {
  if (running >= 2) throw new Error('Password service busy')
  running++
  try {
    return await new Promise<Buffer>((resolve, reject) =>
      scrypt(value, Buffer.from(salt, 'hex'), 32, parameters, (err, key) => err ? reject(err) : resolve(key)))
  } finally { running-- }
}

/** 只持久化独立随机盐及其派生结果。 */
export async function encodePassword(value: string) {
  const salt = randomBytes(16).toString('hex')
  return salt + ':' + (await derive(value, salt)).toString('hex')
}

/** 未注册或未设密码也执行同样的计算。 */
export async function matchesPassword(value: string, verifier?: string) {
  const [salt, hash] = (verifier ?? dummy).split(':')
  const equal = timingSafeEqual(await derive(value, salt), Buffer.from(hash, 'hex'))
  return !!verifier && equal
}
