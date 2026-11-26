import { createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import type { RecordStore } from '../record-store.ts'
import { encodePassword, matchesPassword, validPassword } from './password.ts'

const minute = 60_000
export const sessionLifetime = 7 * 24 * 60 * minute
export const mailPurposes = ['login', 'reset', 'set-password', 'email-old', 'email-new', 'delete'] as const
export type MailPurpose = typeof mailPurposes[number]
export class AccountError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}
type Challenge = { id: string; digest: string; binding: string; expires: number; issued: number; attempts: number; version: string }
type Device = { hash: string; expires: number }
type Account = { id: string; email: string; devices: Device[]; agreements: Record<string, number>; password?: string; revision?: string }
type Login = { ownerKey: string; expires: number }
type Proof = { challenge: unknown; code: unknown }
type Actor = { key: string; hash: string; account: Account; expires: number }
export type SessionInfo = { id: string; label: string; expires: number; hasPassword: boolean; devices: number }
export type MailDelivery = (email: string, code: string, purpose: MailPurpose) => Promise<void>
const invalidProof = () => new AccountError(400, '验证码无效或已过期，请重新核对。')
const signInRequired = () => new AccountError(401, '登录已失效，请重新登录。')
const invalidLogin = () => new AccountError(400, '邮箱或密码不正确。')

/** 账号记录与本机项目分离，所有身份变更使用事务提交。 */
export class EmailAccounts {
  private store: RecordStore
  private secret: string
  private deliver: MailDelivery
  readonly version: string
  readonly closedMailbox?: string
  private now: () => number
  constructor(store: RecordStore, secret: string, version: string, deliver: MailDelivery, now = Date.now, closedMailbox?: string) {
    if (!/^[a-f0-9]{64}$/i.test(secret) || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(version)) throw Error('账号服务配置无效')
    if (closedMailbox !== undefined) this.closedMailbox = this.email(closedMailbox)
    // 封闭验收的账号索引、验证码与会话使用独立命名空间，避免复用其他版本的凭据。
    this.secret = this.closedMailbox
      ? createHmac('sha256', secret).update('closed-preview|' + version + '|' + this.closedMailbox).digest('hex')
      : secret
    this.store = store; this.version = version; this.deliver = deliver; this.now = now
  }
  /** 按用途隔离邮箱索引、验证码和会话摘要。 */
  private digest(purpose: string, value: string) { return createHmac('sha256', this.secret).update(purpose + '|' + value).digest('hex') }
  /** 邮箱归一化后参与索引与发送。 */
  private email(input: unknown) {
    const value = typeof input === 'string' ? input.trim().toLowerCase() : ''
    if (value.length > 254 || !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(value)) throw new AccountError(400, '请填写有效邮箱。')
    if (this.closedMailbox && value !== this.closedMailbox) throw new AccountError(403, '当前预览仅面向指定测试邮箱。')
    return value
  }
  /** 只接受本次展示的协议版本。 */
  private checkConsent(value: unknown) { if (value !== this.version) throw new AccountError(409, '请重新阅读并勾选当前版本的协议。') }
  /** 拒绝长度不合规的密码。 */
  private newPassword(value: unknown) {
    if (!validPassword(value)) throw new AccountError(400, '请设置 15 至 128 个字符的密码。')
    return value
  }
  /** 按服务端时钟维护限次窗口。 */
  private async quota(key: string, cap: number) {
    const time = this.now()
    const row = await this.store.get<{ count: number; until: number }>('public-rate', key)
    const next = row && row.until > time ? row : { count: 0, until: time + 60 * minute }
    if (next.count >= cap) throw new AccountError(429, '请求过于频繁，请稍后重试。')
    await this.store.put('public-rate', key, { ...next, count: next.count + 1 })
  }
  /** 同时限制目标邮箱和连接来源的频率。 */
  private async limit(purpose: string, email: string, peer: string) {
    await this.quota(this.digest(purpose + '-email', email), purpose === 'mail' ? 8 : 20)
    await this.quota(this.digest(purpose + '-peer', peer), 60)
  }
  /** 同时检查会话的到期时间、所属账号及该账号的设备记录。 */
  private async actor(token: string): Promise<Actor | null> {
    if (!/^[a-f0-9]{64}$/.test(token)) return null
    const hash = this.digest('session', token)
    const row = await this.store.get<Login>('public-session', hash)
    if (!row || row.expires <= this.now()) return null
    const account = await this.store.get<Account>('public-user', row.ownerKey)
    if (!account?.devices.some(d => d.hash === hash && d.expires > this.now())) return null
    if (this.closedMailbox && account.email !== this.closedMailbox) return null
    return { key: row.ownerKey, hash, account, expires: row.expires }
  }
  /** 敏感操作必须持有仍有效的登录会话。 */
  private async requireActor(token: string) {
    const actor = await this.actor(token)
    if (!actor) throw signInRequired()
    return actor
  }
  /** 绑定用途、账号代际、操作会话和目标邮箱，避免跨用途及旧账号复用。 */
  private async context(purpose: MailPurpose, input: unknown, token: string) {
    const actor = purpose === 'login' || purpose === 'reset' ? null : await this.requireActor(token)
    const changing = purpose === 'email-old' || purpose === 'email-new'
    const target = changing || !actor ? this.email(input) : actor.account.email
    if (changing && target === actor?.account.email) throw new AccountError(400, '请填写新的邮箱地址。')
    const to = actor && purpose !== 'email-new' ? actor.account.email : target
    const key = this.digest('email', to)
    const owner = await this.store.get<Account>('public-user', key)
    const binding = this.digest('binding', JSON.stringify([purpose, target, owner?.id, owner?.revision, actor?.account.id, actor?.account.revision, actor?.hash]))
    return { to, key, owner, binding }
  }
  /** 先提交验证码状态再投递，投递失败只撤销本次记录。 */
  async send(input: unknown, consent: unknown, peer: string, purpose: MailPurpose = 'login', token = '') {
    this.checkConsent(consent)
    if (!mailPurposes.includes(purpose)) throw new AccountError(400, '验证码用途无效。')
    if (this.closedMailbox) {
      if (purpose !== 'login') throw new AccountError(403, '封闭验收仅开放验证码登录与退出。')
      this.email(input)
    }
    const id = randomUUID(), code = String(randomInt(1_000_000)).padStart(6, '0')
    const context = await this.store.transaction(async () => {
      const data = await this.context(purpose, input, token)
      const time = this.now(), last = await this.store.get<Challenge>('public-otp', data.key)
      if (last && time - last.issued < minute) throw new AccountError(429, '请在一分钟后重新获取验证码。')
      await this.limit('mail', data.to, peer)
      await this.store.put('public-otp', data.key, { id, binding: data.binding, issued: time, expires: time + 10 * minute, attempts: 0, version: this.version, digest: this.digest('code', id + ':' + code) })
      return data
    })
    try { await this.deliver(context.to, code, purpose) }
    catch {
      await this.store.transaction(async () => {
        if ((await this.store.get<Challenge>('public-otp', context.key))?.id === id) await this.store.delete('public-otp', context.key)
      })
      throw new AccountError(503, '验证码邮件发送失败，请稍后重试。')
    }
    return { challenge: id }
  }
  /** 调用者收到 null 后须在事务提交后报错，以保留输错次数。 */
  private async validate(purpose: MailPurpose, input: unknown, token: string, proof: Proof) {
    const ctx = await this.context(purpose, input, token)
    const row = await this.store.get<Challenge>('public-otp', ctx.key)
    if (!row || row.id !== proof.challenge || row.binding !== ctx.binding || row.version !== this.version || row.expires <= this.now() || row.attempts >= 5) return null
    if (typeof proof.code !== 'string' || !/^\d{6}$/.test(proof.code) || !timingSafeEqual(Buffer.from(row.digest, 'hex'), Buffer.from(this.digest('code', row.id + ':' + proof.code), 'hex'))) {
      await this.store.put('public-otp', ctx.key, { ...row, attempts: row.attempts + 1 })
      return null
    }
    return ctx
  }
  /** 返回界面需要的脱敏账号状态。 */
  private info(account: Account, expires: number): SessionInfo {
    const [name, host] = account.email.split('@')
    return { id: account.id, label: name.slice(0, 2) + '***@' + host, expires, hasPassword: !!account.password, devices: account.devices.filter(d => d.expires > this.now()).length }
  }
  /** 删除已撤销的会话，只保留指定的当前设备。 */
  private async dropDevices(account: Account, keep?: string) {
    const retained: Device[] = []
    for (const d of account.devices) {
      if (d.hash === keep && d.expires > this.now()) retained.push(d)
      else await this.store.delete('public-session', d.hash)
    }
    account.devices = retained
  }
  /** 在同一事务内注销设备凭据并更新账号设备列表。 */
  private async removeSession(token: string) {
    const actor = await this.actor(token)
    if (!actor) return
    await this.store.put('public-user', actor.key, { ...actor.account, devices: actor.account.devices.filter(d => d.hash !== actor.hash) })
    await this.store.delete('public-session', actor.hash)
  }
  /** 在事务中轮换 Cookie，保持账号的项目分区编号稳定。 */
  private async issue(account: Account, oldToken: string, releaseOthers = false) {
    const key = this.digest('email', account.email), oldHash = this.digest('session', oldToken)
    const active = account.devices.filter(d => d.expires > this.now() && d.hash !== oldHash)
    if (active.length >= 3 && !releaseOthers) throw new AccountError(409, '已达到三台登录设备上限。可用邮箱验证码退出其他设备后登录。')
    if (oldToken && !account.devices.some(d => d.hash === oldHash)) await this.removeSession(oldToken)
    for (const device of account.devices) {
      if (releaseOthers || device.expires <= this.now() || device.hash === oldHash) await this.store.delete('public-session', device.hash)
    }
    const token = randomBytes(32).toString('hex'), hash = this.digest('session', token), expires = this.now() + sessionLifetime
    const devices = [...(releaseOthers ? [] : active), { hash, expires }]
    const updated = { ...account, devices, agreements: { ...account.agreements, [this.version]: this.now() } }
    await this.store.put('public-user', key, updated)
    await this.store.put('public-session', hash, { ownerKey: key, expires })
    return { token, user: this.info(updated, expires) }
  }
  /** 验证码只消费一次，首次验证成功后建立独立账号编号。 */
  async verify(input: unknown, challenge: unknown, code: unknown, consent: unknown, oldToken: string, releaseOthers = false) {
    this.checkConsent(consent)
    const result = await this.store.transaction(async () => {
      const ctx = await this.validate('login', input, '', { challenge, code })
      if (!ctx) return null
      const account = ctx.owner ?? { id: randomUUID(), email: ctx.to, devices: [], agreements: {} }
      await this.store.delete('public-otp', ctx.key)
      return this.issue(account, oldToken, releaseOthers)
    })
    if (!result) throw invalidProof()
    return result
  }
  /** 取得已验证会话以及当前的账号设置状态。 */
  /** 核验会话和读写权益共享同一事务，切换账号后不能沿用旧授权。 */
  withMember<T>(token: string, action: (store: RecordStore, owner: string, now: number) => Promise<T>) {
    return this.store.transaction(async () => {
      const actor = await this.requireActor(token)
      return action(this.store, actor.account.id, this.now())
    })
  }
  async session(token: string) {
    return this.store.transaction(async () => { const a = await this.actor(token); return a ? this.info(a.account, a.expires) : null })
  }
  /** 校验期间若密码或邮箱已改变，即使比对通过也不会放行旧凭据。 */
  async passwordLogin(input: unknown, password: unknown, version: unknown, peer: string, oldToken: string) {
    this.checkConsent(version)
    const email = this.email(input), key = this.digest('email', email)
    if (typeof password !== 'string' || Array.from(password).length > 128) throw invalidLogin()
    const initial = await this.store.transaction(async () => { await this.limit('password', email, peer); return this.store.get<Account>('public-user', key) })
    if (!await matchesPassword(password, initial?.password) || !initial) throw invalidLogin()
    return this.store.transaction(async () => {
      const account = await this.store.get<Account>('public-user', key)
      if (!account || account.id !== initial.id || account.revision !== initial.revision || account.password !== initial.password) throw invalidLogin()
      return this.issue(account, oldToken)
    })
  }
  /** 先验证再计算哈希，提交前再次核验以覆盖并发重置、注销与换绑。 */
  async passwordByCode(purpose: 'set-password' | 'reset', input: unknown, token: string, proof: Proof, newValue: unknown, version: unknown) {
    this.checkConsent(version)
    const value = this.newPassword(newValue)
    const first = await this.store.transaction(() => this.validate(purpose, input, token, proof))
    if (!first?.owner || (purpose === 'set-password' && first.owner.password)) throw invalidProof()
    const password = await encodePassword(value)
    const result = await this.store.transaction(async () => {
      const ctx = await this.validate(purpose, input, token, proof)
      if (!ctx?.owner || (purpose === 'set-password' && ctx.owner.password)) return null
      const account = { ...ctx.owner, password, revision: randomUUID() }
      await this.store.delete('public-otp', ctx.key)
      if (purpose === 'set-password') return this.issue(account, token, true)
      await this.dropDevices(account)
      await this.store.put('public-user', ctx.key, account)
      return { ok: true as const }
    })
    if (!result) throw invalidProof()
    return result
  }
  /** 核验旧密码，再轮换当前会话并撤销其他设备。 */
  async changePassword(token: string, old: unknown, value: unknown, peer: string) {
    const fresh = this.newPassword(value)
    if (typeof old !== 'string' || Array.from(old).length > 128) throw invalidLogin()
    const before = await this.store.transaction(async () => { const a = await this.requireActor(token); await this.limit('password', a.account.email, peer); return a.account })
    if (!await matchesPassword(old, before.password)) throw new AccountError(400, '当前密码不正确。')
    const password = await encodePassword(fresh)
    return this.store.transaction(async () => {
      const a = await this.requireActor(token)
      if (a.account.password !== before.password || a.account.revision !== before.revision) throw signInRequired()
      await this.store.delete('public-otp', a.key)
      return this.issue({ ...a.account, password, revision: randomUUID() }, token, true)
    })
  }
  /** 两份证明均绑定同一当前会话、同一新地址，旧地址和新地址在同一事务中切换。 */
  async changeEmail(token: string, newEmail: unknown, oldProof: Proof, newProof: Proof) {
    const result = await this.store.transaction(async () => {
      const a = await this.requireActor(token)
      const old = await this.validate('email-old', newEmail, token, oldProof)
      if (!old) return null
      const dest = await this.validate('email-new', newEmail, token, newProof)
      if (!dest) return null
      if (dest.owner) throw new AccountError(409, '此邮箱无法绑定，请选择其他地址。')
      await this.dropDevices(a.account)
      await this.store.delete('public-user', old.key)
      await this.store.delete('public-otp', old.key)
      await this.store.delete('public-otp', dest.key)
      return this.issue({ ...a.account, email: dest.to, revision: randomUUID() }, '', true)
    })
    if (!result) throw invalidProof()
    return result
  }
  /** 原子删除云端账号、验证码和全部会话。 */
  async erase(token: string, proof: Proof) {
    const removed = await this.store.transaction(async () => {
      const ctx = await this.validate('delete', undefined, token, proof)
      if (!ctx?.owner) return false
      await this.dropDevices(ctx.owner)
      await this.store.delete('public-user', ctx.key)
      await this.store.delete('public-otp', ctx.key)
      return true
    })
    if (!removed) throw invalidProof()
  }
  /** 保留本次登录，撤销该账号的其他会话。 */
  async revokeOthers(token: string) {
    return this.store.transaction(async () => { const a = await this.requireActor(token); await this.dropDevices(a.account, a.hash); await this.store.put('public-user', a.key, a.account); return this.info(a.account, a.expires) })
  }
  /** 退出当前浏览器。 */
  revoke(token: string) { return this.store.transaction(() => this.removeSession(token)) }
}
