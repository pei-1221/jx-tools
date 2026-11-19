import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
/** Versioned authenticated record encryption. AAD prevents swapping records between keys. */
export class Vault {
  private key: Buffer
  /** 校验并载入独立保管的三十二字节数据密钥。 */
  constructor(hex: string) {
    if (!/^[a-f0-9]{64}$/i.test(hex)) throw new Error('JX_DATA_KEY 必须为独立保管的32字节十六进制密钥')
    this.key = Buffer.from(hex, 'hex')
  }
  /** 使用随机初始向量和记录上下文对数据做认证加密。 */
  seal(value: unknown, context: string) {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', this.key, iv, { authTagLength: 16 })
    cipher.setAAD(Buffer.from(context))
    const bytes = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()])
    return JSON.stringify({ v: 1, iv: iv.toString('hex'), tag: cipher.getAuthTag().toString('hex'), ciphertext: bytes.toString('base64') })
  }
  /** 核对密文格式、上下文及认证标签后还原数据，失败时抛错。 */
  open<T>(serialized: string, context: string): T {
    const envelope = JSON.parse(serialized)
    if (envelope?.v !== 1 || typeof envelope.iv !== 'string' || !/^[0-9a-f]{24}$/i.test(envelope.iv) ||
        typeof envelope.tag !== 'string' || !/^[0-9a-f]{32}$/i.test(envelope.tag) || typeof envelope.ciphertext !== 'string') throw new Error('加密记录格式无效')
    const decipher = createDecipheriv('aes-256-gcm', this.key, Buffer.from(envelope.iv, 'hex'), { authTagLength: 16 })
    decipher.setAAD(Buffer.from(context)); decipher.setAuthTag(Buffer.from(envelope.tag, 'hex'))
    return JSON.parse(Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext, 'base64')), decipher.final()]).toString('utf8')) as T
  }
}
