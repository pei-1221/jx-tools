import { Vault } from './vault.ts'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, chmodSync } from 'node:fs'
import { dirname } from 'node:path'
import { randomUUID, randomBytes, scryptSync, timingSafeEqual, createHmac } from 'node:crypto'

export const modules = ['attendance', 'cleaning', 'statistics', 'chart'] as const
export type Role = 'owner' | 'operator' | 'viewer'
export type Account = { id: string; name: string; role: Role; modules: string[]; disabled: boolean; hash: string; salt: string; totp: string; email?: string; emailVerified?: boolean; recovery?: string[]; pending?: boolean }
export function password(value: string, salt: string) { return scryptSync(value, salt, 64).toString('hex') }
export function equals(a: string, b: string) { const left = Buffer.from(a), right = Buffer.from(b); return left.length === right.length && timingSafeEqual(left, right) }
export function otp(secret: string, at = Date.now()) {
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor(at / 30000)))
  const bytes = createHmac('sha1', Buffer.from(secret, 'hex')).update(counter).digest()
  const offset = bytes[19] & 15
  return String((bytes.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0')
}
export function validOtp(secret: string, value: string) {
  return /^\d{6}$/.test(value) && [-1, 0, 1].some(n => equals(otp(secret, Date.now() + n * 30000), value))
}
export function newAccount(name: string, pass: string, role: Role, scope: string[], secret: string): Account {
  if (!/^[a-zA-Z0-9@._-]{3,80}$/.test(name) || pass.length < 14 || !/^[0-9a-f]{40}$/.test(secret)) throw new Error('账号、密码或验证器密钥格式无效')
  const salt = randomBytes(24).toString('hex')
  return { id: randomUUID(), name, role, modules: scope, disabled: false, salt, hash: password(pass, salt), totp: secret }
}
export class Store {
  db: DatabaseSync
  private vault?: Vault
  constructor(path: string, key?: string) {
    if (key) this.vault = new Vault(key)
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync(path)
    if (path !== ':memory:') chmodSync(path,0o600)
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA secure_delete=ON; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS records (kind TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(kind,id));')
  }
  private decode<T>(kind: string, id: string, data: string): T {
    const raw = JSON.parse(data)
    if (raw?.ciphertext) { if (!this.vault) throw new Error('缺少数据解密密钥'); return this.vault.open<T>(data, kind + ':' + id) }
    return raw as T
  }
  private encode(kind: string, id: string, data: unknown) { return this.vault ? this.vault.seal(data, kind + ':' + id) : JSON.stringify(data) }
  migrateEncryption() {
    if (!this.vault) throw new Error('缺少数据加密密钥')
    let changed=false
    this.transaction(() => { for (const r of this.db.prepare('SELECT kind,id,data FROM records').all()) { const kind=String(r.kind),id=String(r.id),data=String(r.data); const decoded=this.decode(kind,id,data); if(!JSON.parse(data)?.ciphertext){this.put(kind,id,decoded);changed=true} } this.db.exec('PRAGMA user_version=1') })
    if(changed)this.db.exec('PRAGMA wal_checkpoint(TRUNCATE); VACUUM; PRAGMA wal_checkpoint(TRUNCATE)')
  }
  list<T>(kind: string): T[] { return this.db.prepare('SELECT id,data FROM records WHERE kind=? ORDER BY rowid DESC').all(kind).map(r => this.decode<T>(kind,String(r.id),String(r.data))) }
  entries<T>(kind: string): { id: string; value: T }[] { return this.db.prepare('SELECT id,data FROM records WHERE kind=? ORDER BY rowid DESC').all(kind).map(r => ({ id: String(r.id), value: this.decode<T>(kind,String(r.id),String(r.data)) })) }
  get<T>(kind: string, id: string): T | undefined { const row = this.db.prepare('SELECT data FROM records WHERE kind=? AND id=?').get(kind, id); return row ? this.decode<T>(kind,id,String(row.data)) : undefined }
  put(kind: string, id: string, data: unknown) { this.db.prepare('INSERT INTO records VALUES (?,?,?) ON CONFLICT(kind,id) DO UPDATE SET data=excluded.data').run(kind, id, this.encode(kind,id,data)) }
  insert(kind: string, id: string, data: unknown) { return this.db.prepare('INSERT OR IGNORE INTO records VALUES (?,?,?)').run(kind, id, this.encode(kind,id,data)).changes > 0 }
  delete(kind: string, id: string) { this.db.prepare('DELETE FROM records WHERE kind=? AND id=?').run(kind, id) }
  transaction(fn: () => void) { this.db.exec('BEGIN IMMEDIATE'); try { fn(); this.db.exec('COMMIT') } catch (e) { this.db.exec('ROLLBACK'); throw e } }
  audit(actor: string, action: string, target: string) { const id = randomUUID(); this.put('audit', id, { id, at: new Date().toISOString(), actor, action, target }) }
  close() { this.db.close() }
}
export type Usage = { id: string; module: string; device: string; flow: string; operation: string; stage: string; outcome: string; version: string; source: string; duration: number; code: string; at: string }
export const stages = ['visit', 'import', 'rules', 'review', 'export']
export function usage(raw: Record<string, unknown>): Usage {
  const keys = ['id', 'module', 'device', 'flow', 'operation', 'stage', 'outcome', 'version', 'source', 'duration', 'code']
  if (Object.keys(raw).some(k => !keys.includes(k))) throw new Error('不允许的统计字段')
  for (const key of ['id', 'device', 'flow', 'operation']) if (typeof raw[key] !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(raw[key] as string)) throw new Error('标识无效')
  if (!modules.includes(raw.module as typeof modules[number]) || !stages.includes(String(raw.stage)) || !['start','success','failure','cancel'].includes(String(raw.outcome))) throw new Error('事件无效')
  if (typeof raw.version !== 'string' || !/^[\d.]{1,20}$/.test(raw.version) || !['web','direct'].includes(String(raw.source)) || typeof raw.duration !== 'number' || !Number.isFinite(raw.duration) || raw.duration < 0 || raw.duration > 86400000 || !['', 'IMPORT_FAILED', 'RULES_FAILED', 'REVIEW_FAILED', 'EXPORT_FAILED'].includes(String(raw.code))) throw new Error('事件字段无效')
  return { ...raw, at: new Date().toISOString() } as Usage
}
export function metrics(events: Usage[]) {
  const unique = (rows: Usage[], key: keyof Usage) => new Set(rows.map(e => e[key])).size
  const terminals = events.filter(e => ['success','failure'].includes(e.outcome))
  const starts = new Set(events.filter(e => e.stage === 'import' && e.outcome === 'start').map(e => e.flow))
  const completed = new Set(events.filter(e => e.stage === 'export' && e.outcome === 'success' && starts.has(e.flow)).map(e => e.flow))
  return { devices: unique(events, 'device'), operations: unique(events.filter(e => e.outcome === 'start' && e.stage !== 'visit'), 'operation'), success: terminals.filter(e => e.outcome === 'success' && e.stage !== 'visit').length, failures: terminals.filter(e => e.outcome === 'failure').length, cancelled: events.filter(e => e.outcome === 'cancel').length, exports: unique(events.filter(e => e.stage === 'export' && e.outcome === 'success'), 'device'), flowStarts: starts.size, flowCompleted: completed.size, stages: stages.filter(s => s !== 'visit').map(stage => ({ stage, count: unique(events.filter(e => e.stage === stage && e.outcome === 'success'), 'flow') })) }
}
