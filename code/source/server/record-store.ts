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
/** 把 SQLite 包装为顺序执行的异步记录库，同一实例复用适配器。 */
export function recordStore(source: Store | RecordStore): RecordStore {
  if (!(source instanceof Store)) return source
  const cached = adapters.get(source)
  if (cached) return cached
  const context = new AsyncLocalStorage<boolean>()
  let tail: Promise<unknown> = Promise.resolve()
  /** 同一异步上下文内直接执行，外部操作加入队列，保持 SQLite 访问顺序。 */
  const run = <T>(fn: () => T | Promise<T>): Promise<T> => {
    if (context.getStore()) return Promise.resolve().then(fn)
    const next = tail.then(/* 轮到此操作时进入专属上下文，让嵌套读取可以复用队列位置。 */ () => context.run(true, fn))
    tail = next.catch(/* 前项失败后恢复队列尾部，其他操作仍可继续。 */ () => undefined)
    return next
  }
  const adapter: RecordStore = {
    backend: 'SQLite',
    list: /* 将同种记录的列表读取加入 SQLite 队列。 */ <T>(kind: string) => run(/* 取出该种类的全部业务值。 */ () => source.list<T>(kind)),
    entries: /* 安排读取同一类型的记录编号和值。 */ <T>(kind: string) => run(/* 在当前队列位置读取带编号的记录。 */ () => source.entries<T>(kind)),
    get: /* 安排按类型和编号读取单条记录。 */ <T>(kind: string, id: string) => run(/* 从 SQLite 取回指定记录，缺失时返回空值。 */ () => source.get<T>(kind, id)),
    put: /* 将新增或覆盖记录的操作排入队列。 */ (kind, id, data) => run(/* 按类型和编号写入新版本的数据。 */ () => { source.put(kind, id, data) }),
    insert: /* 安排一次仅在目标不存在时生效的插入操作。 */ (kind, id, data) => run(/* 执行条件插入并保留是否成功新增的结果。 */ () => source.insert(kind, id, data)),
    delete: /* 安排删除指定记录。 */ (kind, id) => run(/* 按类型和编号执行 SQLite 删除。 */ () => { source.delete(kind, id) }),
    audit: /* 将操作者、动作及目标提交到审计队列。 */ (actor, action, target) => run(/* 在 SQLite 中保存本次审计事件。 */ () => { source.audit(actor, action, target) }),
    health: /* 在队列内验证 SQLite 可以响应查询。 */ () => run(/* 执行轻量只读查询探测连接。 */ () => { source.db.prepare('SELECT 1').get() }),
    transaction: /* 在独占队列位置运行事务，关联的读写一起提交或回滚。 */ fn => run(/* 取得写锁后等待业务回调完成，失败时回滚并传递异常。 */ async () => {
      source.db.exec('BEGIN IMMEDIATE')
      try { const result = await fn(); source.db.exec('COMMIT'); return result }
      catch (error) { source.db.exec('ROLLBACK'); throw error }
    }),
  }
  adapters.set(source, adapter)
  return adapter
}
