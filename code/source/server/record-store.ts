import { AsyncLocalStorage } from 'node:async_hooks'
import { Store } from './store.ts'

/** Storage boundary shared by local SQLite and CloudBase. No credentials in callers. */
export interface RecordStore {
  readonly backend: string
  list<T>(kind: string): Promise<T[]>
  entries<T>(kind: string): Promise<{ id: string; value: T }[]>
  get<T>(kind: string, id: string): Promise<T | undefined>
  put(kind: string, id: string, data: unknown): Promise<void>
  insert(kind: string, id: string, data: unknown): Promise<boolean>
  delete(kind: string, id: string): Promise<void>
  /** Database-only callback: CloudBase may replay explicit write conflicts, never external side effects. */
  transaction<T>(fn: () => Promise<T>): Promise<T>
  audit(actor: string, action: string, target: string): Promise<void>
  health(): Promise<void>
}

const adapters = new WeakMap<Store, RecordStore>()
/** Serialize connection access while an asynchronous SQLite transaction is open. */
export function recordStore(source: Store | RecordStore): RecordStore {
  if (!(source instanceof Store)) return source
  const cached = adapters.get(source)
  if (cached) return cached
  const context = new AsyncLocalStorage<boolean>()
  let tail: Promise<unknown> = Promise.resolve()
  const run = <T>(fn: () => T | Promise<T>): Promise<T> => {
    if (context.getStore()) return Promise.resolve().then(fn)
    const next = tail.then(() => context.run(true, fn))
    tail = next.catch(() => undefined)
    return next
  }
  const adapter: RecordStore = {
    backend: 'SQLite',
    list: <T>(kind: string) => run(() => source.list<T>(kind)),
    entries: <T>(kind: string) => run(() => source.entries<T>(kind)),
    get: <T>(kind: string, id: string) => run(() => source.get<T>(kind, id)),
    put: (kind, id, data) => run(() => { source.put(kind, id, data) }),
    insert: (kind, id, data) => run(() => source.insert(kind, id, data)),
    delete: (kind, id) => run(() => { source.delete(kind, id) }),
    audit: (actor, action, target) => run(() => { source.audit(actor, action, target) }),
    health: () => run(() => { source.db.prepare('SELECT 1').get() }),
    transaction: fn => run(async () => {
      source.db.exec('BEGIN IMMEDIATE')
      try { const result = await fn(); source.db.exec('COMMIT'); return result }
      catch (error) { source.db.exec('ROLLBACK'); throw error }
    }),
  }
  adapters.set(source, adapter)
  return adapter
}
