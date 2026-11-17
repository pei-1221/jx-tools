import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
/** Versioned authenticated record encryption. AAD prevents swapping records between keys. */
export class Vault {
  private key: Buffer
  constructor(hex: string) {
    if (!/^[a-f0-9]{64}$/i.test(hex)) throw new Error('JX_DATA_KEY 必须为独立保管的32字节十六进制密钥')
    this.key = Buffer.from(hex, 'hex')
  }
  seal(value: unknown, context: string) {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', this.key, iv)
    cipher.setAAD(Buffer.from(context))
    const bytes = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()])
    return JSON.stringify({ v: 1, iv: iv.toString('hex'), tag: cipher.getAuthTag().toString('hex'), ciphertext: bytes.toString('base64') })
  }
  open<T>(serialized: string, context: string): T {
    const envelope = JSON.parse(serialized)
    if (envelope.v !== 1 || typeof envelope.ciphertext !== 'string') throw new Error('加密记录格式无效')
    const decipher = createDecipheriv('aes-256-gcm', this.key, Buffer.from(envelope.iv, 'hex'))
    decipher.setAAD(Buffer.from(context)); decipher.setAuthTag(Buffer.from(envelope.tag, 'hex'))
    return JSON.parse(Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext, 'base64')), decipher.final()]).toString('utf8')) as T
  }
}
