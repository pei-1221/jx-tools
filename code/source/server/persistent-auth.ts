import { createHmac, timingSafeEqual } from 'node:crypto'
import { digest, token } from './auth.ts'
import type { Documents } from './documents.ts'

function decodeBase32(text: string) {
  if (!/^[A-Z2-7]{32,128}$/.test(text)) throw Error('验证器密钥无效。')
  let bits = ''
  for (const c of text)
    bits += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
      .indexOf(c)
      .toString(2)
      .padStart(5, '0')
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((n) => parseInt(n, 2)))
}
export function totp(secret: string, now = Date.now(), digits = 6) {
  const bytes = Buffer.alloc(8)
  bytes.writeBigUInt64BE(BigInt(Math.floor(now / 30000)))
  const h = createHmac('sha1', decodeBase32(secret)).update(bytes).digest(),
    offset = h[19] & 15
  return String((h.readUInt32BE(offset) & 0x7fffffff) % 10 ** digits).padStart(
    digits,
    '0',
  )
}
export type StoredSession = {
  csrf: string
  created: number
  touched: number
  epoch: string
}
export class PersistentAuth {
  private db: Documents
  private epoch: string
  constructor(db: Documents, epoch = 'local') {
    this.db = db
    this.epoch = epoch
  }
  issue(now = Date.now()) {
    const key = token(),
      csrf = token()
    return this.db
      .set('session:' + digest(key), {
        kind: 'session',
        csrf,
        created: now,
        touched: now,
        epoch: this.epoch,
        expiresAt: now + 8 * 3600000,
      })
      .then(() => ({ key, csrf }))
  }
  read(key: string, now = Date.now()) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(key)) return Promise.resolve(undefined)
    return this.db.transaction(async (tx) => {
      const id = 'session:' + digest(key),
        value = await tx.get(id)
      if (!value) return undefined
      const session = value as unknown as StoredSession
      if (
        session.epoch !== this.epoch ||
        now - session.touched >= 30 * 60000 ||
        now - session.created >= 8 * 3600000
      ) {
        await tx.delete(id)
        return undefined
      }
      await tx.set(id, { ...value, touched: now })
      return session
    })
  }
  remove(key: string) {
    return this.db.delete('session:' + digest(key))
  }
  allow(key: string, max: number, duration: number, now = Date.now()) {
    return this.db.transaction(async (tx) => {
      const id =
          'rate:' + createHmac('sha256', this.epoch).update(key).digest('hex'),
        previous = await tx.get(id)
      const start = Number(previous?.start ?? 0),
        fresh = !previous || now - start >= duration
      const count = fresh ? 1 : Number(previous?.count ?? 0) + 1
      await tx.set(id, {
        kind: 'rate',
        start: fresh ? now : start,
        count: Math.min(count, max + 1),
        expiresAt: (fresh ? now : start) + duration,
      })
      return count <= max
    })
  }
  verifySecondFactor(
    secret: string,
    code: unknown,
    now = Date.now(),
    recoveryHashes: string[] = [],
  ) {
    if (typeof code !== 'string' || code.length > 80)
      return Promise.resolve(false)
    return this.db.transaction(async (tx) => {
      const identity = digest(secret),
        step = Math.floor(now / 30000)
      if (/^\d{6}$/.test(code)) {
        const previous = Number((await tx.get('otp:' + identity))?.step ?? -1)
        for (const candidate of [step, step - 1, step + 1]) {
          if (candidate <= previous) continue
          if (
            timingSafeEqual(
              Buffer.from(code),
              Buffer.from(totp(secret, candidate * 30000)),
            )
          ) {
            await tx.set('otp:' + identity, { kind: 'otp', step: candidate })
            return true
          }
        }
      } else if (recoveryHashes.includes(digest(code))) {
        const id = 'recovery:' + identity + ':' + digest(code)
        if (!(await tx.get(id))) {
          await tx.set(id, { kind: 'recovery', usedAt: now })
          return true
        }
      }
      return false
    })
  }
}
