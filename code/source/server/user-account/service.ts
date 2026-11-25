import { createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import type { RecordStore } from '../record-store.ts'

const minute = 60_000
export const sessionLifetime = 7 * 24 * 60 * minute
export class AccountError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}
type Challenge = { id: string; digest: string; expires: number; issued: number; attempts: number; version: string }
type Device = { hash: string; expires: number }
type Account = { id: string; email: string; devices: Device[]; agreements: Record<string, number> }
type Login = { ownerKey: string; expires: number }
export type SessionInfo = { id: string; label: string; expires: number }
export type MailDelivery = (email: string, code: string) => Promise<void>

/** 公共账号仅处理验证码、协议版本和会话，项目内容没有对应的网络接口。 */
export class EmailAccounts {
  private store: RecordStore
  private secret: string
  private deliver: MailDelivery
  readonly version: string
  private now: () => number
  constructor(store: RecordStore, secret: string, version: string, deliver: MailDelivery, now = Date.now) {
    if (!/^[a-f0-9]{64}$/i.test(secret) || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(version)) throw Error('账号服务配置无效')
    this.store = store; this.secret = secret; this.version = version; this.deliver = deliver; this.now = now
  }
  /** 按用途隔离邮箱索引、验证码和会话摘要。 */
  private digest(purpose: string, value: string) { return createHmac('sha256', this.secret).update(purpose + '|' + value).digest('hex') }
  /** 邮箱按同一规则归一，供发送与校验使用。 */
  private email(input: unknown) {
    const value = typeof input === 'string' ? input.trim().toLowerCase() : ''
    if (value.length > 254 || !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(value)) throw new AccountError(400,'请填写有效邮箱。')
    return value
  }
  /** 发送和登录均要求用户明确选择当前有效的协议版本。 */
  private checkConsent(consent: unknown) {
    if (consent !== this.version) throw new AccountError(409,'请重新阅读并勾选当前版本的协议。')
  }
  /** 在共享数据库内限制每小时发信量；不保存原始网络地址。 */
  private async quota(key: string, cap: number, time: number) {
    const row = await this.store.get<{ count: number; until: number }>('public-rate', key)
    const next = row && row.until > time ? row : { count: 0, until: time + 60 * minute }
    if (next.count >= cap) throw new AccountError(429,'请求过于频繁，请稍后重试。')
    await this.store.put('public-rate',key,{ ...next, count: next.count + 1 })
  }
  /** 新挑战取代旧码；发信放在事务外，数据库冲突重试不会重复发信。 */
  async send(input: unknown, consent: unknown, peer: string) {
    this.checkConsent(consent)
    const email = this.email(input), key = this.digest('email',email), id = randomUUID(), time = this.now()
    const code = String(randomInt(1_000_000)).padStart(6,'0')
    await this.store.transaction(async () => {
      const last = await this.store.get<Challenge>('public-otp',key)
      if (last && time - last.issued < minute) throw new AccountError(429,'请在一分钟后重新获取验证码。')
      await this.quota(key, 8, time)
      await this.quota(this.digest('peer',peer), 60, time)
      await this.store.put('public-otp',key,{ id, issued: time, expires: time + 10 * minute, version: this.version, attempts: 0, digest: this.digest('code',id + ':' + code) })
    })
    try { await this.deliver(email,code) }
    catch {
      await this.store.transaction(async () => {
        if ((await this.store.get<Challenge>('public-otp',key))?.id === id) await this.store.delete('public-otp',key)
      })
      throw new AccountError(503,'验证码邮件发送失败，请稍后重试。')
    }
    return { challenge: id }
  }
  /** 构造仅供工作台显示的脱敏账号资料。 */
  private info(account: Account, expires: number): SessionInfo {
    const [name,host] = account.email.split('@')
    return { id: account.id, label: name.slice(0,2) + '***@' + host, expires }
  }
  /** 消费验证码、记录协议、轮换浏览器会话在一次事务中提交。 */
  async verify(input: unknown, challenge: unknown, code: unknown, consent: unknown, oldToken: string) {
    this.checkConsent(consent)
    const email = this.email(input), key = this.digest('email',email)
    const rejected = new AccountError(400,'验证码无效或已过期，请重新核对。')
    if (typeof challenge !== 'string' || challenge.length !== 36 || typeof code !== 'string' || !/^\d{6}$/.test(code)) throw rejected
    const time = this.now(), token = randomBytes(32).toString('hex'), hash = this.digest('session',token)
    const user = await this.store.transaction(async () => {
      const item = await this.store.get<Challenge>('public-otp',key)
      if (!item || item.id !== challenge || item.version !== consent || item.expires <= time || item.attempts >= 5) return null
      if (!timingSafeEqual(Buffer.from(item.digest,'hex'),Buffer.from(this.digest('code',challenge + ':' + code),'hex'))) {
        await this.store.put('public-otp',key,{ ...item, attempts: item.attempts + 1 })
        return null
      }
      const previous = await this.store.get<Account>('public-user',key)
      const account = previous ?? { id: randomUUID(), email, devices: [], agreements: {} }
      const devices = account.devices.filter(d => d.expires > time && d.hash !== this.digest('session',oldToken))
      if (devices.length >= 3) throw new AccountError(409,'已达到三台登录设备上限，请先在一台旧设备上退出。')
      if (oldToken) await this.removeSession(oldToken)
      const expires = time + sessionLifetime
      await this.store.delete('public-otp',key)
      for (const d of account.devices.filter(d => d.expires <= time)) await this.store.delete('public-session', d.hash)
      await this.store.put('public-user',key,{ ...account, devices: [...devices,{ hash, expires }], agreements: { ...account.agreements, [this.version]: time } })
      await this.store.put('public-session',hash,{ ownerKey: key, expires })
      return this.info(account,expires)
    })
    if (!user) throw rejected
    return { token, user }
  }
  /** 只接受服务器产生的会话，按当前有效期和设备清单确认身份。 */
  async session(token: string): Promise<SessionInfo | null> {
    if (!/^[a-f0-9]{64}$/.test(token)) return null
    const hash = this.digest('session',token)
    return this.store.transaction(async () => {
      const login = await this.store.get<Login>('public-session',hash)
      if (!login || login.expires <= this.now()) return null
      const account = await this.store.get<Account>('public-user',login.ownerKey)
      return account?.devices.some(d => d.hash === hash) ? this.info(account,login.expires) : null
    })
  }
  /** 撤销当前会话，只更新该会话归属账号的设备清单。 */
  private async removeSession(token: string) {
    if (!/^[a-f0-9]{64}$/.test(token)) return
    const hash = this.digest('session',token)
    const record = await this.store.get<Login>('public-session',hash)
    if (!record) return
    const account = await this.store.get<Account>('public-user',record.ownerKey)
    if (account) await this.store.put('public-user',record.ownerKey,{ ...account, devices: account.devices.filter(d => d.hash !== hash) })
    await this.store.delete('public-session',hash)
  }
  /** 主动退出和切换账号共用撤销逻辑，各自在调用方的单个事务中提交。 */
  revoke(token: string) { return this.store.transaction(() => this.removeSession(token)) }
}
