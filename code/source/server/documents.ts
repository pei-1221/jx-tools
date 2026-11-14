import { DatabaseSync } from 'node:sqlite'

export type Document = { kind: string; [key: string]: unknown }
export interface DocumentTransaction {
  get(id: string): Promise<Document | undefined>
  set(id: string, value: Document): Promise<void>
  delete(id: string): Promise<void>
}
export interface Documents extends DocumentTransaction {
  expired(
    now: number,
    limit?: number,
  ): Promise<{ id: string; value: Document }[]>
  scan(
    kind: string,
    after?: string,
    limit?: number,
    direction?: 'asc' | 'desc',
  ): Promise<{ id: string; value: Document }[]>
  transaction<T>(work: (tx: DocumentTransaction) => Promise<T>): Promise<T>
  close(): void
  readonly storage: string
}
/** Serialises async callbacks so unrelated requests cannot observe uncommitted writes. */
export class SqliteDocuments implements Documents {
  readonly storage = 'SQLite（本机持久化）'
  private db: DatabaseSync
  private tail: Promise<unknown> = Promise.resolve()
  private raw: DocumentTransaction
  constructor(path: string) {
    this.db = new DatabaseSync(path)
    this.db.exec(
      'PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS operations_documents (id TEXT PRIMARY KEY, kind TEXT NOT NULL, value TEXT NOT NULL); CREATE INDEX IF NOT EXISTS operations_kind ON operations_documents(kind,id);',
    )
    this.raw = {
      get: async (id) => {
        const r = this.db
          .prepare('SELECT value FROM operations_documents WHERE id=?')
          .get(id)
        return r ? (JSON.parse(String(r.value)) as Document) : undefined
      },
      set: async (id, value) => {
        this.db
          .prepare(
            'INSERT INTO operations_documents(id,kind,value) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET kind=excluded.kind,value=excluded.value',
          )
          .run(id, value.kind, JSON.stringify(value))
      },
      delete: async (id) => {
        this.db.prepare('DELETE FROM operations_documents WHERE id=?').run(id)
      },
    }
  }
  transaction<T>(work: (tx: DocumentTransaction) => Promise<T>): Promise<T> {
    const run = this.tail.then(async () => {
      this.db.exec('BEGIN IMMEDIATE')
      try {
        const result = await work(this.raw)
        this.db.exec('COMMIT')
        return result
      } catch (e) {
        this.db.exec('ROLLBACK')
        throw e
      }
    })
    this.tail = run.catch(() => undefined)
    return run
  }
  get(id: string) {
    return this.transaction((tx) => tx.get(id))
  }
  set(id: string, value: Document) {
    return this.transaction((tx) => tx.set(id, value))
  }
  delete(id: string) {
    return this.transaction((tx) => tx.delete(id))
  }
  scan(
    kind: string,
    after = '',
    limit = 100,
    direction: 'asc' | 'desc' = 'asc',
  ) {
    const order = direction === 'desc' ? 'DESC' : 'ASC',
      op = direction === 'desc' ? '<' : '>'
    return this.transaction(async () =>
      this.db
        .prepare(
          `SELECT id,value FROM operations_documents WHERE kind=?${after ? ' AND id' + op + '?' : ''} ORDER BY id ${order} LIMIT ?`,
        )
        .all(kind, ...(after ? [after] : []), Math.min(100, limit))
        .map((r) => ({
          id: String(r.id),
          value: JSON.parse(String(r.value)) as Document,
        })),
    )
  }
  close() {
    this.db.close()
  }
  expired(now: number, limit = 50) {
    return this.transaction(async () =>
      this.db
        .prepare(
          "SELECT id,value FROM operations_documents WHERE json_extract(value,'$.expiresAt') <= ? ORDER BY json_extract(value,'$.expiresAt') LIMIT ?",
        )
        .all(now, Math.min(limit, 100))
        .map((r) => ({
          id: String(r.id),
          value: JSON.parse(String(r.value)) as Document,
        })),
    )
  }
}
/** Only expiring operational records are removed; feedback and reports are retained. */
export async function pruneExpired(
  db: Documents,
  now = Date.now(),
  limit = 50,
) {
  const rows = await db.expired(now, limit)
  let deleted = 0
  for (const row of rows)
    await db.transaction(async (tx) => {
      const current = await tx.get(row.id)
      if (
        current &&
        typeof current.expiresAt === 'number' &&
        current.expiresAt <= now &&
        (/^(receipt|usage):\d{4}-\d{2}-\d{2}$/.test(current.kind) ||
          ['session', 'rate', 'usage-quota'].includes(current.kind))
      ) {
        await tx.delete(row.id)
        deleted++
      }
    })
  return { deleted, more: rows.length >= limit }
}
export async function allDocuments(
  db: Documents,
  kind: string,
  maximum = 10000,
) {
  const rows: { id: string; value: Document }[] = []
  let after = ''
  for (;;) {
    const batch = await db.scan(kind, after)
    rows.push(...batch)
    if (rows.length > maximum)
      throw Error('查询数量超过保护上限，请缩小范围或归档。')
    if (batch.length < 100) return rows
    after = batch[batch.length - 1].id
  }
}
