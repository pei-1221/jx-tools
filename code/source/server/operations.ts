import { randomUUID } from 'node:crypto'
import type { Documents, DocumentTransaction } from './documents.ts'
import { allDocuments } from './documents.ts'
import { ServiceError } from './store.ts'
import { validateSettings } from '../src/operations/contracts.ts'
import type {
  Settings,
  UsageEvent,
  UsageReport,
  UsageRow,
  Incident,
} from '../src/operations/contracts.ts'
import type { Audit } from '../src/admin/contracts.ts'

const defaults: Settings = {
  revision: 0,
  notice: '',
  feedbackEnabled: true,
  telemetryEnabled: true,
  updatedAt: '',
}
export class OperationsStore {
  private db: Documents
  constructor(db: Documents) {
    this.db = db
  }
  async audit(
    actor: string,
    action: string,
    detail = '',
    tx: DocumentTransaction = this.db,
  ) {
    await tx.set('audit:' + new Date().toISOString() + ':' + randomUUID(), {
      kind: 'ops-audit',
      at: new Date().toISOString(),
      actor,
      action,
      detail,
      ticket: '',
    })
  }
  async settings(): Promise<Settings> {
    return (
      ((await this.db.get('settings'))?.data as Settings) ?? { ...defaults }
    )
  }
  updateSettings(raw: unknown, actor: string) {
    let input
    try {
      input = validateSettings(raw)
    } catch {
      throw new ServiceError(400, '运营设置无效。')
    }
    return this.db.transaction(async (tx) => {
      const old = ((await tx.get('settings'))?.data as Settings) ?? defaults
      if (old.revision !== input.revision)
        throw new ServiceError(409, '设置已变化，请重新读取；草稿未提交。')
      const next = {
        ...input,
        revision: old.revision + 1,
        updatedAt: new Date().toISOString(),
      }
      await tx.set('settings', { kind: 'settings', data: next })
      await this.audit(
        actor,
        '修改运营设置',
        JSON.stringify({ previous: old, next }),
        tx,
      )
      return next
    })
  }
  async ingest(events: UsageEvent[]) {
    const now = new Date().toISOString(),
      date = now.slice(0, 10)
    // Each event is independently committed. Retrying a partially successful batch is safe.
    for (const e of events)
      await this.db.transaction(async (tx) => {
        const settings =
          ((await tx.get('settings'))?.data as Settings) ?? defaults
        if (!settings.telemetryEnabled) return
        if (await tx.get('receipt:' + e.id)) return
        const quota = await tx.get('usage-quota:' + date),
          count = Number(quota?.count ?? 0)
        if (count >= 20000)
          throw new ServiceError(429, '当日统计已达保护上限。')
        const suffix = [e.module, e.operation, e.version].join(':'),
          id = 'usage:' + date + ':' + suffix
        const old = await tx.get(id)
        const row: UsageRow = (old?.data as UsageRow) ?? {
          module: e.module,
          operation: e.operation,
          version: e.version,
          success: 0,
          failure: 0,
          cancelled: 0,
          durationMs: 0,
          maxMs: 0,
        }
        row[e.result]++
        row.durationMs += e.durationMs
        row.maxMs = Math.max(row.maxMs, e.durationMs)
        await tx.set(id, {
          kind: 'usage:' + date,
          data: row,
          date,
          expiresAt: Date.parse(date) + 91 * 86400000,
        })
        await tx.set('receipt:' + e.id, {
          kind: 'receipt:' + date,
          expiresAt: Date.now() + 7 * 86400000,
        })
        await tx.set('usage-quota:' + date, {
          kind: 'usage-quota',
          count: count + 1,
          date,
          expiresAt: Date.parse(date) + 2 * 86400000,
        })
        if (e.result === 'failure') {
          const incidentId = 'incident:' + suffix,
            previous = (await tx.get(incidentId))?.data as Incident | undefined
          const next: Incident = previous
            ? {
                ...previous,
                count: previous.count + 1,
                lastAt: now,
                status:
                  previous.status === 'resolved' ? 'open' : previous.status,
                revision: previous.revision + 1,
              }
            : {
                id: suffix,
                module: e.module,
                operation: e.operation,
                version: e.version,
                count: 1,
                firstAt: now,
                lastAt: now,
                status: 'open',
                note: '',
                revision: 0,
              }
          await tx.set(incidentId, { kind: 'incident', data: next })
        }
      })
    return { ok: true }
  }
  async usage(days: number): Promise<UsageReport> {
    if (![7, 30, 90].includes(days))
      throw new ServiceError(400, '请选择7、30或90天。')
    const rows = new Map<string, UsageRow>(),
      trend: UsageReport['trend'] = []
    for (let i = days - 1; i >= 0; i--) {
      const date = new Date(Date.now() - i * 86400000)
        .toISOString()
        .slice(0, 10)
      const values = await allDocuments(this.db, 'usage:' + date, 1000)
      let count = 0
      for (const { value } of values) {
        const r = value.data as UsageRow,
          key = [r.module, r.operation, r.version].join(':')
        const target = rows.get(key) ?? {
          ...r,
          success: 0,
          failure: 0,
          cancelled: 0,
          durationMs: 0,
          maxMs: 0,
        }
        target.success += r.success
        target.failure += r.failure
        target.cancelled += r.cancelled
        target.durationMs += r.durationMs
        target.maxMs = Math.max(target.maxMs, r.maxMs)
        rows.set(key, target)
        count += r.success + r.failure + r.cancelled
      }
      trend.push({ date, count })
    }
    return {
      total: trend.reduce((n, r) => n + r.count, 0),
      rows: [...rows.values()],
      trend,
      days,
      serverTime: new Date().toISOString(),
    }
  }
  async incidents() {
    return (await allDocuments(this.db, 'incident', 500))
      .map((r) => r.value.data as Incident)
      .sort((a, b) => b.lastAt.localeCompare(a.lastAt))
  }
  async updateIncident(
    id: string,
    input: { revision: number; status: Incident['status']; note: string },
    actor: string,
  ) {
    if (
      !['open', 'investigating', 'resolved'].includes(input.status) ||
      typeof input.note !== 'string' ||
      input.note.length > 2000 ||
      !Number.isSafeInteger(input.revision)
    )
      throw new ServiceError(400, '异常处理内容无效。')
    return this.db.transaction(async (tx) => {
      const previous = (await tx.get('incident:' + id))?.data as
        Incident | undefined
      if (!previous) throw new ServiceError(404, '异常不存在。')
      if (previous.revision !== input.revision)
        throw new ServiceError(409, '异常记录已变化，请刷新后再处理。')
      const next = { ...previous, ...input, revision: previous.revision + 1 }
      await tx.set('incident:' + id, { kind: 'incident', data: next })
      await this.audit(actor, '处理异常', JSON.stringify({ id, ...input }), tx)
      return next
    })
  }
  async auditList(): Promise<Audit[]> {
    return (await this.db.scan('ops-audit', '', 100, 'desc')).map((r) => ({
      id: r.id,
      at: String(r.value.at),
      actor: String(r.value.actor),
      action: String(r.value.action),
      detail: String(r.value.detail),
      ticket: '',
    }))
  }
}
