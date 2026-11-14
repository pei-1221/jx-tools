import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { digest } from './auth.ts'
import { supportLimits, validateUpdate } from '../src/admin/contracts.ts'
import type {
  Audit,
  Dashboard,
  FeedbackInput,
  Note,
  Report,
  Ticket,
  TicketDetail,
} from '../src/admin/contracts.ts'

export class ServiceError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
type Row = {
  id: string
  requestId: string
  receiptHash: string
  payloadHash: string
  createdAt: string
  updatedAt: string
  content: string
  report: string | null
  status: Ticket['status']
  priority: Ticket['priority']
  owner: string
  tags: string
  reply: string
  revision: number
  demo: number
}
export class SupportStore {
  private db: DatabaseSync
  constructor(path: string) {
    this.db = new DatabaseSync(path)
    this.db
      .exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS tickets (
        id TEXT PRIMARY KEY, requestId TEXT UNIQUE NOT NULL, receiptHash TEXT NOT NULL, payloadHash TEXT NOT NULL,
        createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL, content TEXT NOT NULL, report TEXT,
        status TEXT NOT NULL DEFAULT 'new', priority TEXT NOT NULL DEFAULT 'normal', owner TEXT NOT NULL DEFAULT '',
        tags TEXT NOT NULL DEFAULT '', reply TEXT NOT NULL DEFAULT '', revision INTEGER NOT NULL DEFAULT 0, demo INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY, ticket TEXT NOT NULL REFERENCES tickets(id), at TEXT NOT NULL, author TEXT NOT NULL, text TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY, at TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, ticket TEXT NOT NULL, detail TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS tickets_status ON tickets(status,createdAt);
      CREATE INDEX IF NOT EXISTS notes_ticket ON notes(ticket);
      CREATE INDEX IF NOT EXISTS audit_ticket ON audit(ticket);`)
  }
  close() {
    this.db.close()
  }
  private transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }
  audit(actor: string, action: string, ticket = '', detail = '') {
    this.db
      .prepare(
        'INSERT INTO audit(at,actor,action,ticket,detail) VALUES(?,?,?,?,?)',
      )
      .run(new Date().toISOString(), actor, action, ticket, detail)
  }
  private row(id: string) {
    const row = this.db.prepare('SELECT * FROM tickets WHERE id=?').get(id) as
      | Row
      | undefined
    if (!row) throw new ServiceError(404, '反馈不存在。')
    return row
  }
  private ticket(row: Row): Ticket {
    const content = JSON.parse(row.content) as Omit<
      FeedbackInput,
      'report' | 'requestId' | 'receiptKey' | 'consent'
    >
    return {
      ...content,
      id: row.id,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      status: row.status,
      priority: row.priority,
      owner: row.owner,
      tags: row.tags,
      reply: row.reply,
      revision: row.revision,
      hasReport: row.report !== null,
      demo: !!row.demo,
    }
  }
  submit(input: FeedbackInput, demo = false) {
    const {
      report,
      requestId,
      receiptKey,
      consent: _consent,
      ...content
    } = input
    void _consent
    const payloadHash = digest(JSON.stringify({ content, report }))
    return this.transaction(() => {
      const previous = this.db
        .prepare('SELECT * FROM tickets WHERE requestId=?')
        .get(requestId) as Row | undefined
      if (previous) {
        if (
          previous.receiptHash !== digest(receiptKey) ||
          previous.payloadHash !== payloadHash
        )
          throw new ServiceError(409, '提交内容已变化，请重新提交。')
        return { id: previous.id }
      }
      const budget = this.db
        .prepare(
          'SELECT count(*) AS count, coalesce(sum(length(CAST(content AS BLOB))+coalesce(length(CAST(report AS BLOB)),0)),0) AS size FROM tickets',
        )
        .get()!
      if (
        Number(budget.count) >= supportLimits.tickets ||
        Number(budget.size) +
          Buffer.byteLength(JSON.stringify({ content, report })) >
          256 * 1024 * 1024
      )
        throw new ServiceError(503, '反馈容量已达上限，请稍后联系管理员。')
      const id = randomUUID(),
        now = new Date().toISOString()
      this.db
        .prepare(
          'INSERT INTO tickets(id,requestId,receiptHash,payloadHash,createdAt,updatedAt,content,report,demo) VALUES(?,?,?,?,?,?,?,?,?)',
        )
        .run(
          id,
          requestId,
          digest(receiptKey),
          payloadHash,
          now,
          now,
          JSON.stringify(content),
          report ? JSON.stringify(report) : null,
          demo ? 1 : 0,
        )
      this.audit(
        demo ? '本地演示' : '用户提交',
        '新增反馈',
        id,
        report ? '包含用户确认提交的报表' : '仅反馈文字',
      )
      return { id }
    })
  }
  lookup(id: string, key: string) {
    const row = this.db.prepare('SELECT * FROM tickets WHERE id=?').get(id) as
      | Row
      | undefined
    if (!row || row.receiptHash !== digest(key))
      throw new ServiceError(404, '编号或查询密钥无效。')
    return {
      id,
      title: this.ticket(row).title,
      status: row.status,
      reply: row.reply,
      updatedAt: row.updatedAt,
    }
  }
  list(params: URLSearchParams) {
    const page = Math.max(
      1,
      Math.min(1000, Math.floor(Number(params.get('page'))) || 1),
    )
    const q = (params.get('q') ?? '').trim().slice(0, 200)
    const clauses: string[] = [],
      args: (string | number)[] = []
    for (const key of ['status', 'priority', 'module', 'category']) {
      const value = params.get(key)
      if (value) {
        clauses.push(
          (key === 'module' || key === 'category'
            ? `json_extract(content,'$.${key}')`
            : key) + '=?',
        )
        args.push(value)
      }
    }
    if (params.get('report') === 'yes') clauses.push('report IS NOT NULL')
    for (const key of ['from', 'to']) {
      const value = params.get(key)
      if (!value) continue
      if (
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) ||
        !Number.isFinite(Date.parse(value))
      )
        throw new ServiceError(400, '筛选日期无效。')
      clauses.push(key === 'from' ? 'createdAt>=?' : 'createdAt<=?')
      args.push(value)
    }
    if (q) {
      clauses.push(
        '(instr(lower(content),lower(?))>0 OR instr(id,?)>0 OR instr(owner,?)>0 OR instr(tags,?)>0)',
      )
      args.push(q, q, q, q)
    }
    const where = clauses.length ? ' WHERE ' + clauses.join(' AND ') : ''
    const total = Number(
      this.db.prepare('SELECT count(*) AS n FROM tickets' + where).get(...args)!
        .n,
    )
    const rows = this.db
      .prepare(
        'SELECT * FROM tickets' +
          where +
          ' ORDER BY createdAt DESC,id LIMIT 20 OFFSET ?',
      )
      .all(...args, (page - 1) * 20) as Row[]
    return {
      rows: rows.map((row) => this.ticket(row)),
      total,
      page,
      pageSize: 20,
    }
  }
  detail(id: string, actor: string): TicketDetail {
    const row = this.row(id)
    this.audit(actor, '查看反馈', id)
    return {
      ticket: this.ticket(row),
      notes: this.db
        .prepare(
          'SELECT id,at,author,text FROM notes WHERE ticket=? ORDER BY id DESC LIMIT 200',
        )
        .all(id) as Note[],
      audit: this.auditList(id),
      ...(row.report ? { report: JSON.parse(row.report) as Report } : {}),
    }
  }
  update(id: string, input: ReturnType<typeof validateUpdate>, actor: string) {
    return this.transaction(() => {
      const old = this.row(id)
      if (old.revision !== input.revision)
        throw new ServiceError(
          409,
          '其他页面已更新此反馈，请刷新后再保存；当前草稿已保留。',
        )
      const changed = this.db
        .prepare(
          'UPDATE tickets SET status=?,priority=?,owner=?,tags=?,reply=?,revision=revision+1,updatedAt=? WHERE id=? AND revision=?',
        )
        .run(
          input.status,
          input.priority,
          input.owner,
          input.tags,
          input.reply,
          new Date().toISOString(),
          id,
          input.revision,
        )
      if (!Number(changed.changes))
        throw new ServiceError(409, '反馈已更新，请重新读取。')
      if (input.note)
        this.db
          .prepare('INSERT INTO notes(ticket,at,author,text) VALUES(?,?,?,?)')
          .run(id, new Date().toISOString(), actor, input.note)
      this.audit(
        actor,
        '更新反馈',
        id,
        JSON.stringify({
          status: [old.status, input.status],
          priority: [old.priority, input.priority],
          owner: input.owner,
          replyChanged: input.reply !== old.reply,
          noteAdded: !!input.note,
        }),
      )
      return this.ticket(this.row(id))
    })
  }
  removeReport(id: string, revision: number, actor: string) {
    return this.transaction(() => {
      const row = this.row(id)
      if (row.revision !== revision)
        throw new ServiceError(409, '反馈已变化，请刷新后再操作。')
      this.db
        .prepare(
          'UPDATE tickets SET report=NULL,revision=revision+1,updatedAt=? WHERE id=?',
        )
        .run(new Date().toISOString(), id)
      this.audit(actor, '删除报表附件', id, '保留反馈文字及处理记录')
      return { ok: true }
    })
  }
  auditList(ticket?: string) {
    return (
      ticket
        ? this.db
            .prepare(
              'SELECT * FROM audit WHERE ticket=? ORDER BY id DESC LIMIT 100',
            )
            .all(ticket)
        : this.db
            .prepare('SELECT * FROM audit ORDER BY id DESC LIMIT 100')
            .all()
    ) as Audit[]
  }
  dashboard(): Dashboard {
    const row = this.db
      .prepare(
        `SELECT count(*) AS total,
      sum(CASE WHEN status NOT IN ('resolved','archived') THEN 1 ELSE 0 END) AS open,
      sum(CASE WHEN priority='urgent' AND status NOT IN ('resolved','archived') THEN 1 ELSE 0 END) AS urgent,
      sum(CASE WHEN status='resolved' THEN 1 ELSE 0 END) AS resolved,
      sum(CASE WHEN demo=1 THEN 1 ELSE 0 END) AS demo,
      sum(CASE WHEN report IS NOT NULL THEN 1 ELSE 0 END) AS withReport,
      sum(CASE WHEN createdAt>=? THEN 1 ELSE 0 END) AS recent FROM tickets`,
      )
      .get(new Date(Date.now() - 7 * 86400_000).toISOString())!
    const group = (key: string) =>
      this.db
        .prepare(
          `SELECT json_extract(content,'$.${key}') AS key,count(*) AS count FROM tickets GROUP BY 1 ORDER BY count DESC`,
        )
        .all() as { key: string; count: number }[]
    return {
      demo: Number(row.demo),
      total: Number(row.total),
      open: Number(row.open),
      urgent: Number(row.urgent),
      resolved: Number(row.resolved),
      withReport: Number(row.withReport),
      recent: Number(row.recent),
      byModule: group('module'),
      byCategory: group('category'),
      trend: this.db
        .prepare(
          'SELECT substr(createdAt,1,10) AS date,count(*) AS count FROM tickets WHERE createdAt>=? GROUP BY 1 ORDER BY 1',
        )
        .all(new Date(Date.now() - 14 * 86400_000).toISOString()) as {
        date: string
        count: number
      }[],
      serverTime: new Date().toISOString(),
    }
  }
}
