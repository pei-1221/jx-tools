import {
  randomBytes,
  scrypt as derive,
  timingSafeEqual,
  createHash,
} from 'node:crypto'
import { promisify } from 'node:util'
const scrypt = promisify(derive)
export const token = () => randomBytes(32).toString('base64url')
export const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex')
export async function passwordHash(password: string) {
  if (password.length < 14 || password.length > 256)
    throw Error('管理员密码需14—256字符。')
  const salt = randomBytes(16).toString('hex')
  const key = (await scrypt(password, salt, 64)) as Buffer
  return salt + ':' + key.toString('hex')
}
export async function passwordMatches(password: unknown, hash: string) {
  if (
    typeof password !== 'string' ||
    password.length > 256 ||
    !/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(hash)
  )
    return false
  const [salt, expected] = hash.split(':')
  const actual = (await scrypt(password, salt, 64)) as Buffer
  return timingSafeEqual(actual, Buffer.from(expected, 'hex'))
}
type Session = { csrf: string; created: number; touched: number }
export class Sessions {
  private values = new Map<string, Session>()
  issue(now = Date.now()) {
    for (const [id, value] of this.values)
      if (
        now - value.touched > 30 * 60_000 ||
        now - value.created > 8 * 3600_000
      )
        this.values.delete(id)
    if (this.values.size >= 1000) throw Error('会话数量已达上限。')
    const key = token(),
      value = { csrf: token(), created: now, touched: now }
    this.values.set(digest(key), value)
    return { key, csrf: value.csrf }
  }
  read(key: string, now = Date.now()) {
    const id = digest(key),
      value = this.values.get(id)
    if (!value) return
    if (
      now - value.touched > 30 * 60_000 ||
      now - value.created > 8 * 3600_000
    ) {
      this.values.delete(id)
      return
    }
    value.touched = now
    return value
  }
  remove(key: string) {
    this.values.delete(digest(key))
  }
}
export class RateLimit {
  private values = new Map<string, { start: number; count: number }>()
  allow(key: string, max: number, duration: number, now = Date.now()) {
    for (const [id, v] of this.values)
      if (now - v.start > 3600_000) this.values.delete(id)
    let value = this.values.get(key)
    if (!value || now - value.start >= duration) {
      if (this.values.size >= 10000) return false
      value = { start: now, count: 0 }
      this.values.set(key, value)
    }
    value.count++
    return value.count <= max
  }
}
