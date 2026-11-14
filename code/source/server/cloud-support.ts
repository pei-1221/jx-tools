import { randomUUID } from 'node:crypto'
import { digest } from './auth.ts'
import { ServiceError } from './store.ts'
import type { SupportStore } from './store.ts'
import { allDocuments } from './documents.ts'
import type { Documents, DocumentTransaction } from './documents.ts'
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

export type SupportBackend = {
  [K in keyof SupportStore]: SupportStore[K] extends (
    ...args: infer A
  ) => infer R
    ? (...args: A) => R | Promise<R>
    : SupportStore[K]
}
export class CloudSupportStore implements SupportBackend {
  private db: Documents
  constructor(db: Documents) {
    this.db = db
  }
  close() {
    /* Shared document connection is owned by the HTTP server. */
  }
  async audit(
    actor: string,
    action: string,
    ticket = '',
    detail = '',
    tx: DocumentTransaction = this.db,
  ) {
    const id = randomUUID(),
      at = new Date().toISOString()
    await tx.set('feedback-audit:' + at + ':' + id, {
      kind: 'feedback-audit',
      data: { id, at, actor, action, ticket, detail },
    })
    if (ticket)
      await tx.set('ticket-audit:' + ticket + ':' + at + ':' + id, {
        kind: 'ticket-audit:' + ticket,
        data: { id, at, actor, action, ticket, detail },
      })
  }
  async submit(input: FeedbackInput, demo = false) {
    const {
      report,
      requestId,
      receiptKey,
      consent: _consent,
      ...content
    } = input
    void _consent
    const payloadHash = digest(JSON.stringify({ content, report })),
      receiptHash = digest(receiptKey)
    return this.db.transaction(async (tx) => {
      const previous = await tx.get('submission:' + requestId)
      if (previous) {
        if (
          previous.payloadHash !== payloadHash ||
          previous.receiptHash !== receiptHash
        )
          throw new ServiceError(409, '提交内容已变化，请重新提交。')
        return { id: String(previous.ticket) }
      }
      const budget = await tx.get('feedback-budget'),
        bytes = Buffer.byteLength(JSON.stringify({ content, report }))
      if (
        Number(budget?.count ?? 0) >= supportLimits.tickets ||
        Number(budget?.bytes ?? 0) + bytes > 256 * 1024 * 1024
      )
        throw new ServiceError(503, '反馈容量已达上限。')
      const id = randomUUID(),
        now = new Date().toISOString()
      const ticket: Ticket = {
        ...content,
        id,
        createdAt: now,
        updatedAt: now,
        status: 'new',
        priority: 'normal',
        owner: '',
        tags: '',
        reply: '',
        revision: 0,
        hasReport: !!report,
        demo,
      }
      await tx.set('ticket:' + id, {
        kind: 'ticket',
        data: ticket,
        receiptHash,
      })
      if (report) await tx.set('report:' + id, { kind: 'report', data: report })
      await tx.set('submission:' + requestId, {
        kind: 'submission',
        ticket: id,
        receiptHash,
        payloadHash,
      })
      await tx.set('feedback-budget', {
        kind: 'feedback-budget',
        bytes: Number(budget?.bytes ?? 0) + bytes,
        count: Number(budget?.count ?? 0) + 1,
      })
      await this.audit(
        demo ? '本地演示' : '用户提交',
        '新增反馈',
        id,
        report ? '用户确认附报表' : '仅反馈文字',
        tx,
      )
      return { id }
    })
  }
  async lookup(id: string, key: string) {
    const row = await this.db.get('ticket:' + id)
    if (!row || row.receiptHash !== digest(key))
      throw new ServiceError(404, '编号或查询密钥无效。')
    const t = row.data as Ticket
    return {
      id,
      title: t.title,
      status: t.status,
      reply: t.reply,
      updatedAt: t.updatedAt,
    }
  }
  async list(params: URLSearchParams) {
    const page = Math.max(
        1,
        Math.min(1000, Math.floor(Number(params.get('page'))) || 1),
      ),
      q = (params.get('q') ?? '').trim().slice(0, 200).toLowerCase()
    for (const k of ['from', 'to']) {
      const v = params.get(k)
      if (
        v &&
        (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v) ||
          !Number.isFinite(Date.parse(v)))
      )
        throw new ServiceError(400, '筛选日期无效。')
    }
    const rows = (await allDocuments(this.db, 'ticket'))
      .map((r) => r.value.data as Ticket)
      .filter((t) => {
        for (const key of ['status', 'priority', 'module', 'category'] as const)
          if (params.get(key) && t[key] !== params.get(key)) return false
        return (
          !(params.get('report') === 'yes' && !t.hasReport) &&
          (!params.get('from') || t.createdAt >= params.get('from')!) &&
          (!params.get('to') || t.createdAt <= params.get('to')!) &&
          (!q ||
            [t.id, t.title, t.description, t.owner, t.tags]
              .join(' ')
              .toLowerCase()
              .includes(q))
        )
      })
      .sort(
        (a, b) =>
          b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id),
      )
    return {
      rows: rows.slice((page - 1) * 20, page * 20),
      total: rows.length,
      page,
      pageSize: 20,
    }
  }
  async detail(id: string, actor: string): Promise<TicketDetail> {
    const row = await this.db.get('ticket:' + id)
    if (!row) throw new ServiceError(404, '反馈不存在。')
    await this.audit(actor, '查看反馈', id)
    const ticket = row.data as Ticket,
      report = (await this.db.get('report:' + id))?.data as Report | undefined
    return {
      ticket,
      notes: (await this.db.scan('note:' + id, '', 100, 'desc')).map(
        (r) => r.value.data as Note,
      ),
      audit: await this.auditList(id),
      ...(report ? { report } : {}),
    }
  }
  update(id: string, input: ReturnType<typeof validateUpdate>, actor: string) {
    return this.db.transaction(async (tx) => {
      const row = await tx.get('ticket:' + id)
      if (!row) throw new ServiceError(404, '反馈不存在。')
      const old = row.data as Ticket
      if (old.revision !== input.revision)
        throw new ServiceError(409, '反馈已变化，请刷新后再保存；草稿已保留。')
      const { note, ...fields } = input,
        now = new Date().toISOString(),
        next = { ...old, ...fields, revision: old.revision + 1, updatedAt: now }
      await tx.set('ticket:' + id, { ...row, data: next })
      if (note) {
        const noteId = randomUUID()
        await tx.set('note:' + id + ':' + now + ':' + noteId, {
          kind: 'note:' + id,
          data: { id: noteId, at: now, author: actor, text: note },
        })
      }
      await this.audit(
        actor,
        '更新反馈',
        id,
        JSON.stringify({
          status: [old.status, input.status],
          priority: [old.priority, input.priority],
          replyChanged: old.reply !== input.reply,
          noteAdded: !!note,
        }),
        tx,
      )
      return next
    })
  }
  removeReport(id: string, revision: number, actor: string) {
    return this.db.transaction(async (tx) => {
      const row = await tx.get('ticket:' + id)
      if (!row) throw new ServiceError(404, '反馈不存在。')
      const ticket = row.data as Ticket
      if (ticket.revision !== revision)
        throw new ServiceError(409, '反馈已变化，请刷新后再操作。')
      await tx.delete('report:' + id)
      await tx.set('ticket:' + id, {
        ...row,
        data: {
          ...ticket,
          hasReport: false,
          revision: revision + 1,
          updatedAt: new Date().toISOString(),
        },
      })
      await this.audit(actor, '删除报表附件', id, '保留反馈和处理记录', tx)
      return { ok: true }
    })
  }
  async auditList(ticket?: string): Promise<Audit[]> {
    return (
      await this.db.scan(
        ticket ? 'ticket-audit:' + ticket : 'feedback-audit',
        '',
        100,
        'desc',
      )
    ).map((r) => r.value.data as Audit)
  }
  async dashboard(): Promise<Dashboard> {
    const rows = (await allDocuments(this.db, 'ticket')).map(
        (r) => r.value.data as Ticket,
      ),
      now = Date.now()
    const group = (key: 'module' | 'category') => {
      const values = new Map<string, number>()
      for (const r of rows) values.set(r[key], (values.get(r[key]) ?? 0) + 1)
      return [...values]
        .map(([key, count]) => ({ key, count }))
        .sort((a, b) => b.count - a.count)
    }
    const days = new Map<string, number>()
    for (const r of rows)
      if (Date.parse(r.createdAt) >= now - 14 * 86400000)
        days.set(
          r.createdAt.slice(0, 10),
          (days.get(r.createdAt.slice(0, 10)) ?? 0) + 1,
        )
    return {
      total: rows.length,
      demo: rows.filter((r) => r.demo).length,
      open: rows.filter((r) => !['resolved', 'archived'].includes(r.status))
        .length,
      urgent: rows.filter(
        (r) =>
          r.priority === 'urgent' &&
          !['resolved', 'archived'].includes(r.status),
      ).length,
      resolved: rows.filter((r) => r.status === 'resolved').length,
      withReport: rows.filter((r) => r.hasReport).length,
      recent: rows.filter((r) => Date.parse(r.createdAt) >= now - 7 * 86400000)
        .length,
      byModule: group('module'),
      byCategory: group('category'),
      trend: [...days]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, count]) => ({ date, count })),
      serverTime: new Date().toISOString(),
    }
  }
}
