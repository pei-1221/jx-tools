import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash, randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { Vault } from './vault.ts'
import type { RecordStore } from './record-store.ts'

// Narrow SDK boundary keeps provider return shapes out of business logic and tests.
export type CloudDocument = { get(): Promise<{ data?: unknown }>; set(data: object): Promise<unknown>; remove(): Promise<unknown> }
export type CloudCollection = {
  doc(id: string): CloudDocument
  where(query: object): { orderBy(field: string, direction: string): { skip(n: number): { limit(n: number): { get(): Promise<{ data?: unknown }> } } } }
}
export type CloudTransaction = { collection(name: string): Pick<CloudCollection, 'doc'>; commit(): Promise<unknown>; rollback(): Promise<unknown> }
export type CloudDatabase = { collection(name: string): CloudCollection; startTransaction(): Promise<CloudTransaction> }
type Envelope = { id: string; kind: string; cipher: string; created: number }
const indexed = new Set(['account', 'session', 'security-token', 'email-change', 'enrollment', 'mail', 'module', 'maintenance'])
/** 将记录种类和业务编号组合成固定长度的文档键。 */
const key = (kind: string, id: string) => createHash('sha256').update(kind + ':' + id).digest('hex')

/** Dedicated private collection; never shares the help CMS collection or browser SDK access. */
export class CloudBaseStore implements RecordStore {
  readonly backend = 'CloudBase 文档数据库'
  private readonly context = new AsyncLocalStorage<CloudTransaction>()
  private readonly vault: Vault
  private readonly db: CloudDatabase
  private readonly collection: string
  /** 限定后台集合命名空间并初始化加密器。 */
  constructor(db: CloudDatabase, secret: string, collection = 'jx_admin_records', purpose: 'admin' | 'user' = 'admin') {
    if (purpose === 'user' ? collection !== 'jx_public_accounts' : !/^jx_admin_[a-z0-9_]+$/.test(collection)) throw new Error('账号与后台须使用各自独立的集合')
    this.vault = new Vault(secret)
    this.db = db
    this.collection = collection
  }
  /** 优先从当前事务取得目标文档引用。 */
  private doc(kind: string, id: string) {
    return (this.context.getStore() ?? this.db).collection(this.collection).doc(key(kind, id))
  }
  /** 兼容普通和事务两种文档响应，仅将确实不存在的记录当作空值。 */
  private async read<T>(kind: string, id: string): Promise<T | undefined> {
    let result: { data?: unknown }
    try { result = await this.doc(kind, id).get() }
    catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'DOCUMENT_NOT_FOUND') return undefined
      throw error
    }
    if (!Array.isArray(result.data) && !(this.context.getStore() && (result.data === null || typeof result.data === 'object' && result.data)))
      throw new Error('数据库文档响应无效')
    // SDK ordinary reads return arrays; transaction reads may return one object.
    const row = (Array.isArray(result.data) ? result.data[0] : result.data) as T | undefined
    return row ?? undefined
  }
  /** 校验记录种类和编号后，以相同上下文解密。 */
  async get<T>(kind: string, id: string): Promise<T | undefined> {
    const row = await this.read<Envelope>(kind, id)
    if (!row) return undefined
    if (row.id !== id || row.kind !== kind) throw new Error('数据库记录身份不匹配')
    return this.vault.open<T>(row.cipher, kind + ':' + id)
  }
  /** 索引类顺序读取，其他类型分页读取；索引不一致或超容量就报错。 */
  async entries<T>(kind: string): Promise<{ id: string; value: T }[]> {
    if (indexed.has(kind)) {
      const index = await this.read<{ ids: string[] }>('_index', kind)
      const result: { id: string; value: T }[] = []
      // Sequential reads keep SDK transaction operations ordered.
      for (const id of index?.ids ?? []) {
        const value = await this.get<T>(kind, id)
        if (value === undefined) throw new Error('数据库索引与记录不一致')
        result.push({ id, value })
      }
      return result.reverse()
    }
    if (this.context.getStore()) throw new Error('大量记录的列表查询不能放入账号事务')
    const rows: { id: string; value: T }[] = []
    for (let offset = 0; offset <= 100000; offset += 100) {
      const response = await this.db.collection(this.collection).where({ kind }).orderBy('_id', 'asc').skip(offset).limit(100).get()
      if (!Array.isArray(response.data)) throw new Error('数据库列表响应无效')
      if (offset === 100000 && response.data.length) throw new Error('查询超过十万条，请归档或使用聚合查询，结果未截断')
      for (const row of response.data as Envelope[]) {
        if (row.kind !== kind || typeof row.id !== 'string') throw new Error('数据库记录无效')
        rows.push({ id: row.id, value: this.vault.open<T>(row.cipher, kind + ':' + row.id) })
      }
      if (response.data.length < 100) break
    }
    return rows
  }
  /** 读取这一种类的全部业务值，省去记录编号。 */
  async list<T>(kind: string) { return (await this.entries<T>(kind)).map(/* 从带编号的记录中提取已解密的值。 */ row => row.value) }
  /** 每次只读一页过期候选；删除前重读，避免与续期或重发竞争。兼容没有 expiresAt 的旧文档。 */
  async cleanAccountPage(kind: 'public-otp'|'public-rate'|'public-session', offset: number, now: number) {
    if (this.collection !== 'jx_public_accounts') throw Error('只允许清理公共账号临时记录')
    const size = 25
    const result = await this.db.collection(this.collection).where({kind}).orderBy('_id','asc').skip(offset).limit(size).get()
    if (!Array.isArray(result.data)) throw Error('账号临时记录分页无效')
    const until = (data: {expires?:number;until?:number}) => (kind === 'public-rate' ? data.until : data.expires) ?? Infinity
    let retained = result.data.length
    for (const row of result.data as Envelope[]) {
      if (row.kind!==kind || typeof row.id!=='string') throw Error('账号临时记录类型无效')
      if (until(this.vault.open(row.cipher,kind+':'+row.id)) > now) continue
      const removed = await this.transaction(async()=>{
        const latest = await this.get<{expires?:number;until?:number}>(kind,row.id)
        if (!latest) return true
        if (until(latest)>now) return false
        await this.delete(kind,row.id)
        return true
      })
      if (removed) retained--
    }
    return result.data.length===size ? offset+retained : 0
  }
  /** 维护索引版本并加密写入，限制索引容量与单条文档大小。 */
  private async write(kind: string, id: string, data: unknown) {
    const existing = await this.read<Envelope>(kind, id)
    if (indexed.has(kind)) {
      const index = await this.read<{ ids: string[]; revision?: number }>('_index', kind) ?? { ids: [] }
      if (!existing) {
        if (index.ids.length >= 1000) throw new Error('后台账号类记录达到安全预算，请清理过期记录后重试')
        index.ids.push(id)
      }
      // A write fence also protects list-based uniqueness checks from snapshot write skew.
      await this.doc('_index', kind).set({ ...index, revision: (index.revision ?? 0) + 1 })
    }
    const cipher = this.vault.seal(data, kind + ':' + id)
    if (Buffer.byteLength(cipher) > 256 * 1024) throw new Error('后台单条记录超过安全预算')
    // TTL is only for unindexed transient guards; indexed records need transactional cleanup.
    const expiry = data && typeof data === 'object' ? data as { expires?: number; until?: number } : {}
    const expires = ['otp','public-otp','public-session'].includes(kind) ? expiry.expires : ['rate-limit','public-rate'].includes(kind) ? expiry.until : undefined
    await this.doc(kind, id).set({ kind, id, cipher, created: existing?.created ?? Date.now(),
      ...(typeof expires === 'number' && Number.isFinite(expires) ? { expiresAt: new Date(expires) } : {}) })
  }
  /** 复用已有事务，独立调用则创建事务保存数据。 */
  async put(kind: string, id: string, data: unknown) {
    if (this.context.getStore()) return this.write(kind, id, data)
    await this.transaction(/* 在新事务内同步更新索引与正文。 */ () => this.write(kind, id, data))
  }
  /** 仅在目标文档不存在时写入，并返回是否新增成功。 */
  async insert(kind: string, id: string, data: unknown) {
    return this.transaction(/* 在一次事务内检查目标文档再插入，已有记录维持原值。 */ async () => {
      if (await this.read(kind, id)) return false
      await this.write(kind, id, data)
      return true
    })
  }
  /** 同时删除实际文档及其索引成员。 */
  async delete(kind: string, id: string) {
    await this.transaction(/* 在当前事务重写有关索引后删除目标文档。 */ async () => {
      if (indexed.has(kind)) {
        const index = await this.read<{ ids: string[] }>('_index', kind) ?? { ids: [] }
        await this.doc('_index', kind).set({ ids: index.ids.filter(/* 保留除目标编号以外的索引成员。 */ value => value !== id) })
      }
      if (this.collection === 'jx_public_accounts' && !await this.read(kind,id)) return
      await this.doc(kind, id).remove()
    })
  }
  /** 嵌套调用共用事务，仅对明确的数据库事务冲突有限重试。 */
  async transaction<T>(fn: () => Promise<T>): Promise<T> {
    if (this.context.getStore()) return fn()
    // Callbacks contain database work only. Never retry unknown/ambiguous commit failures.
    for (let attempt = 0; ; attempt++) {
      const transaction = await this.db.startTransaction()
      try {
        const result = await this.context.run(transaction, fn)
        await transaction.commit()
        return result
      } catch (error) {
        await transaction.rollback().catch(/* 保留原始事务错误，避免回滚异常覆盖失败原因。 */ () => undefined)
        if (attempt >= 2 || !error || typeof error !== 'object' || !('code' in error) || error.code !== 'DATABASE_TRANSACTION_CONFLICT') throw error
        await delay(20 + Math.floor(Math.random() * 40) * (attempt + 1))
      }
    }
  }
  /** 保存带时间、操作者、动作及目标的审计事件。 */
  async audit(actor: string, action: string, target: string) {
    const id = randomUUID()
    await this.put('audit', id, { id, at: new Date().toISOString(), actor, action, target })
  }
  /** 读取账号索引探测数据库连接状态。 */
  async health() { await this.doc('_index', 'account').get() }
}
