import { Vault } from './vault.ts'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, chmodSync } from 'node:fs'
import { dirname } from 'node:path'
import { randomUUID, randomBytes, scryptSync, timingSafeEqual, createHmac } from 'node:crypto'

export const modules = ['attendance', 'cleaning', 'statistics', 'chart'] as const
export type Role = 'owner' | 'operator' | 'viewer'
export type Account = { id: string; name: string; role: Role; modules: string[]; disabled: boolean; hash: string; salt: string; totp: string; email?: string; emailVerified?: boolean; recovery?: string[]; pending?: boolean }
/** 用账号独立盐值和 scrypt 派生密码摘要。 */
export function password(value: string, salt: string) { return scryptSync(value, salt, 64).toString('hex') }
/** 先验证长度，再按常量时间比较两个等长字节串。 */
export function equals(a: string, b: string) { const left = Buffer.from(a), right = Buffer.from(b); return left.length === right.length && timingSafeEqual(left, right) }
/** 按三十秒时间步计算验证器的六位动态码。 */
export function otp(secret: string, at = Date.now()) {
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor(at / 30000)))
  const bytes = createHmac('sha1', Buffer.from(secret, 'hex')).update(counter).digest()
  const offset = bytes[19] & 15
  return String((bytes.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0')
}
/** 校验格式后允许相邻一个时间窗的时钟偏差。 */
export function validOtp(secret: string, value: string) {
  return /^\d{6}$/.test(value) && [-1, 0, 1].some(/* 对当前偏移时间的动态码做常量时间比较。 */ n => equals(otp(secret, Date.now() + n * 30000), value))
}
/** 校验账号参数，生成独立盐值并派生凭据。 */
export function newAccount(name: string, pass: string, role: Role, scope: string[], secret: string): Account {
  if (!/^[a-zA-Z0-9@._-]{3,80}$/.test(name) || pass.length < 14 || !/^[0-9a-f]{40}$/.test(secret)) throw new Error('账号、密码或验证器密钥格式无效')
  const salt = randomBytes(24).toString('hex')
  return { id: randomUUID(), name, role, modules: scope, disabled: false, salt, hash: password(pass, salt), totp: secret }
}
export class Store {
  db: DatabaseSync
  private vault?: Vault
  /** 打开 SQLite，按需创建数据库目录、初始化表结构及加密器。 */
  constructor(path: string, key?: string) {
    if (key) this.vault = new Vault(key)
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync(path)
    if (path !== ':memory:') chmodSync(path,0o600)
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA secure_delete=ON; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS records (kind TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(kind,id));')
  }
  /** 识别密文并绑定记录上下文解密，兼容旧明文记录。 */
  private decode<T>(kind: string, id: string, data: string): T {
    const raw = JSON.parse(data)
    if (raw?.ciphertext) { if (!this.vault) throw new Error('缺少数据解密密钥'); return this.vault.open<T>(data, kind + ':' + id) }
    return raw as T
  }
  /** 已配置密钥时将记录连同上下文密封，否则保存为 JSON。 */
  private encode(kind: string, id: string, data: unknown) { return this.vault ? this.vault.seal(data, kind + ':' + id) : JSON.stringify(data) }
  /** 把旧明文记录迁入加密格式，此操作要求已配置密钥。 */
  migrateEncryption() {
    if (!this.vault) throw new Error('缺少数据加密密钥')
    let changed=false
    this.transaction(/* 在同一事务逐项迁移明文，避免留下部分提交。 */ () => { for (const r of this.db.prepare('SELECT kind,id,data FROM records').all()) { const kind=String(r.kind),id=String(r.id),data=String(r.data); const decoded=this.decode(kind,id,data); if(!JSON.parse(data)?.ciphertext){this.put(kind,id,decoded);changed=true} } this.db.exec('PRAGMA user_version=1') })
    if(changed)this.db.exec('PRAGMA wal_checkpoint(TRUNCATE); VACUUM; PRAGMA wal_checkpoint(TRUNCATE)')
  }
  /** 按写入行号倒序读取同类记录并解码。 */
  list<T>(kind: string): T[] { return this.db.prepare('SELECT id,data FROM records WHERE kind=? ORDER BY rowid DESC').all(kind).map(/* 使用该记录的编号和种类还原业务值。 */ r => this.decode<T>(kind,String(r.id),String(r.data))) }
  /** 列出编号和解码后的数据，保留倒序。 */
  entries<T>(kind: string): { id: string; value: T }[] { return this.db.prepare('SELECT id,data FROM records WHERE kind=? ORDER BY rowid DESC').all(kind).map(/* 把 SQLite 行转换为编号与业务值的组合。 */ r => ({ id: String(r.id), value: this.decode<T>(kind,String(r.id),String(r.data)) })) }
  /** 通过复合键读取单条记录，未命中返回空值。 */
  get<T>(kind: string, id: string): T | undefined { const row = this.db.prepare('SELECT data FROM records WHERE kind=? AND id=?').get(kind, id); return row ? this.decode<T>(kind,id,String(row.data)) : undefined }
  /** 按复合键插入或覆盖编码后的业务数据。 */
  put(kind: string, id: string, data: unknown) { this.db.prepare('INSERT INTO records VALUES (?,?,?) ON CONFLICT(kind,id) DO UPDATE SET data=excluded.data').run(kind, id, this.encode(kind,id,data)) }
  /** 仅在键不存在时插入，以受影响行数判断是否新增。 */
  insert(kind: string, id: string, data: unknown) { return this.db.prepare('INSERT OR IGNORE INTO records VALUES (?,?,?)').run(kind, id, this.encode(kind,id,data)).changes > 0 }
  /** 按种类与编号删除指定记录。 */
  delete(kind: string, id: string) { this.db.prepare('DELETE FROM records WHERE kind=? AND id=?').run(kind, id) }
  /** 取得 SQLite 写锁后执行业务回调，异常时回滚。 */
  transaction(fn: () => void) { this.db.exec('BEGIN IMMEDIATE'); try { fn(); this.db.exec('COMMIT') } catch (e) { this.db.exec('ROLLBACK'); throw e } }
  /** 为审计事件分配随机编号并写入时间、动作与目标。 */
  audit(actor: string, action: string, target: string) { const id = randomUUID(); this.put('audit', id, { id, at: new Date().toISOString(), actor, action, target }) }
  /** 关闭此实例持有的 SQLite 连接。 */
  close() { this.db.close() }
}
export type Usage = { id: string; module: string; device: string; flow: string; operation: string; stage: string; outcome: string; version: string; source: string; duration: number; code: string; at: string }
export const stages = ['visit', 'import', 'rules', 'review', 'export']
/** 按允许字段和取值校验匿名使用事件，并由服务端补记接收时间。 */
export function usage(raw: Record<string, unknown>): Usage {
  const keys = ['id', 'module', 'device', 'flow', 'operation', 'stage', 'outcome', 'version', 'source', 'duration', 'code']
  if (Object.keys(raw).some(/* 查找匿名统计约定以外的字段。 */ k => !keys.includes(k))) throw new Error('不允许的统计字段')
  for (const key of ['id', 'device', 'flow', 'operation']) if (typeof raw[key] !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(raw[key] as string)) throw new Error('标识无效')
  if (!modules.includes(raw.module as typeof modules[number]) || !stages.includes(String(raw.stage)) || !['start','success','failure','cancel'].includes(String(raw.outcome))) throw new Error('事件无效')
  if (typeof raw.version !== 'string' || !/^[\d.]{1,20}$/.test(raw.version) || !['web','direct'].includes(String(raw.source)) || typeof raw.duration !== 'number' || !Number.isFinite(raw.duration) || raw.duration < 0 || raw.duration > 86400000 || !['', 'IMPORT_FAILED', 'RULES_FAILED', 'REVIEW_FAILED', 'EXPORT_FAILED'].includes(String(raw.code))) throw new Error('事件字段无效')
  return { ...raw, at: new Date().toISOString() } as Usage
}
/** 按给定事件集汇总设备、操作、阶段成功数及导入到导出流程。 */
export function metrics(events: Usage[]) {
  /** 按指定事件字段去重计数。 */
  const unique = (rows: Usage[], key: keyof Usage) => new Set(rows.map(/* 提取参与本项去重的字段值。 */ e => e[key])).size
  const terminals = events.filter(/* 识别已经成功或失败的终态操作。 */ e => ['success','failure'].includes(e.outcome))
  const starts = new Set(events.filter(/* 提取作为流程起点的导入开始事件。 */ e => e.stage === 'import' && e.outcome === 'start').map(/* 以流程编号去重导入开始次数。 */ e => e.flow))
  const completed = new Set(events.filter(/* 筛选已有导入起点且成功导出的流程。 */ e => e.stage === 'export' && e.outcome === 'success' && starts.has(e.flow)).map(/* 提取完成导出的流程编号，避免重复计数。 */ e => e.flow))
  return { devices: unique(events, 'device'), operations: unique(events.filter(/* 统计访问以外各业务阶段的操作开始数。 */ e => e.outcome === 'start' && e.stage !== 'visit'), 'operation'), success: terminals.filter(/* 统计访问以外已成功完成的操作。 */ e => e.outcome === 'success' && e.stage !== 'visit').length, failures: terminals.filter(/* 挑出失败终态用于错误数统计。 */ e => e.outcome === 'failure').length, cancelled: events.filter(/* 挑出用户取消的操作。 */ e => e.outcome === 'cancel').length, exports: unique(events.filter(/* 挑出成功导出的记录用于设备去重。 */ e => e.stage === 'export' && e.outcome === 'success'), 'device'), flowStarts: starts.size, flowCompleted: completed.size, stages: stages.filter(/* 逐阶段成效统计跳过访问阶段。 */ s => s !== 'visit').map(/* 计算每个业务阶段已成功的独立流程数。 */ stage => ({ stage, count: unique(events.filter(/* 筛出当前阶段中结果为成功的事件。 */ e => e.stage === stage && e.outcome === 'success'), 'flow') })) }
}
