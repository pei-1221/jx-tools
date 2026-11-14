import cloudbase from '@cloudbase/node-sdk'
import type { Document, Documents, DocumentTransaction } from '../documents.ts'

type RawDocument = {
  get(): Promise<{ data: unknown }>
  set(value: Record<string, unknown>): Promise<unknown>
  remove(): Promise<unknown>
}
type RawCollection = {
  doc(id: string): RawDocument
  where(filter: Record<string, unknown>): {
    orderBy(
      field: string,
      direction: string,
    ): { limit(n: number): { get(): Promise<{ data: unknown }> } }
  }
}
type RawTransaction = { collection(name: string): RawCollection }
export type CloudDatabase = RawTransaction & {
  command: {
    gt(value: string): unknown
    lt(value: string): unknown
    lte(value: Date): unknown
  }
  runTransaction<T>(fn: (tx: RawTransaction) => Promise<T>): Promise<T>
}

function checked<T>(result: T): T {
  if (result && typeof result === 'object' && 'code' in result && result.code)
    throw Error('云数据库操作失败。')
  return result
}

/** Only fixed metadata and a JSON string reach the SDK; no user-controlled field paths or realtime API. */
export class CloudDocuments implements Documents {
  readonly storage = 'CloudBase 文档数据库'
  private db: CloudDatabase
  private collection: string
  constructor(db: CloudDatabase, collection = 'jx_operations') {
    this.db = db
    this.collection = collection
  }
  private ref(tx: RawTransaction, id: string) {
    if (!/^[A-Za-z0-9:._-]{1,300}$/.test(id)) throw Error('数据库记录键无效。')
    return tx.collection(this.collection).doc(id)
  }
  private operations(tx: RawTransaction): DocumentTransaction {
    return {
      get: async (id) => {
        const r = checked(await this.ref(tx, id).get()),
          data = Array.isArray(r.data) ? r.data[0] : r.data
        if (data === null || data === undefined) return undefined
        if (
          typeof data !== 'object' ||
          !('payload' in data) ||
          typeof data.payload !== 'string'
        )
          throw Error('数据库记录结构无效。')
        return JSON.parse(data.payload) as Document
      },
      set: async (id, value) => {
        const payload = JSON.stringify(value)
        if (Buffer.byteLength(payload) > 4 * 1024 * 1024)
          throw Error('云记录超过4MiB保护上限。')
        checked(
          await this.ref(tx, id).set({
            kind: value.kind,
            payload,
            ...(typeof value.expiresAt === 'number'
              ? { expiresAt: new Date(value.expiresAt) }
              : {}),
          }),
        )
      },
      delete: async (id) => {
        checked(await this.ref(tx, id).remove())
      },
    }
  }
  get(id: string) {
    return this.operations(this.db).get(id)
  }
  set(id: string, value: Document) {
    return this.operations(this.db).set(id, value)
  }
  delete(id: string) {
    return this.operations(this.db).delete(id)
  }
  async expired(now: number, limit = 50) {
    const result = checked(
      await this.db
        .collection(this.collection)
        .where({ expiresAt: this.db.command.lte(new Date(now)) })
        .orderBy('expiresAt', 'asc')
        .limit(Math.min(limit, 100))
        .get(),
    )
    if (!Array.isArray(result.data)) throw Error('过期记录查询失败。')
    return result.data.map((row: unknown) => {
      if (
        !row ||
        typeof row !== 'object' ||
        !('_id' in row) ||
        !('payload' in row) ||
        typeof row._id !== 'string' ||
        typeof row.payload !== 'string'
      )
        throw Error('过期记录结构无效。')
      return { id: row._id, value: JSON.parse(row.payload) as Document }
    })
  }
  async scan(
    kind: string,
    after = '',
    limit = 100,
    direction: 'asc' | 'desc' = 'asc',
  ) {
    const r = checked(
      await this.db
        .collection(this.collection)
        .where({
          kind,
          ...(after
            ? {
                _id:
                  direction === 'desc'
                    ? this.db.command.lt(after)
                    : this.db.command.gt(after),
              }
            : {}),
        })
        .orderBy('_id', direction)
        .limit(Math.min(100, limit))
        .get(),
    )
    if (!Array.isArray(r.data)) throw Error('云查询返回结构无效。')
    return r.data.map((value: unknown) => {
      if (
        !value ||
        typeof value !== 'object' ||
        !('_id' in value) ||
        !('payload' in value) ||
        typeof value._id !== 'string' ||
        typeof value.payload !== 'string'
      )
        throw Error('云查询记录无效。')
      return { id: value._id, value: JSON.parse(value.payload) as Document }
    })
  }
  transaction<T>(work: (tx: DocumentTransaction) => Promise<T>) {
    return this.db
      .runTransaction((tx) => work(this.operations(tx)))
      .then(checked)
  }
  close() {
    /* SDK has no long-lived application session. */
  }
}
export function cloudDocuments(env: string) {
  if (!/^[a-zA-Z0-9_-]{3,100}$/.test(env))
    throw Error('必须明确配置 CLOUDBASE_ENV_ID。')
  const app = cloudbase.init({ env, timeout: 10000, throwOnCode: true })
  return new CloudDocuments(app.database() as unknown as CloudDatabase)
}
