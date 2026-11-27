import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { CloudBaseStore, type CloudDatabase, type CloudTransaction, type CloudCollection } from '../server/cloudbase-store.ts'

/** Contract fake: document-only transactions, optimistic conflicts, SDK array/object return shapes. */
/** 创建带版本号和事务快照的文档库替身，覆盖云端返回值差异。 */
function database() {
  const records = new Map<string, object>(), versions = new Map<string, number>()
  let revision = 0
  /** 用指定存储快照提供集合访问，事务写集单独登记。 */
  const collection = (data: Map<string, object>, transactional: boolean, writes = new Set<string>()): CloudCollection => ({
    /** 按文档标识构建读取、替换和删除操作。 */
    doc: id => ({
      /** 模拟事务返回对象、普通查询返回数组，以及缺失文档异常。 */
      get: async () => {
        if (!data.has(id)) throw Object.assign(new Error('absent'), { code: 'DOCUMENT_NOT_FOUND' })
        return { data: transactional ? structuredClone(data.get(id)) : [structuredClone(data.get(id))] }
      },
      /** 复制写入对象并记录被改变的文档标识。 */
      set: async row => { data.set(id, structuredClone(row)); writes.add(id) },
      /** 删除文档，同时登记删除操作以便检测事务冲突。 */
      remove: async () => { data.delete(id); writes.add(id) },
    }),
    /** 缓存字段相等条件，提供后续排序与分页查询。 */
    where: query => ({ /* 固定按文档标识排序，以模拟稳定的分页遍历。 */ orderBy: () => ({ /* 跳过指定数量的匹配文档。 */ skip: offset => ({ /* 将本页最大数量传给最终文档查询。 */ limit: count => ({ /* 按标识排序，筛选并分页，最后返回独立的文档副本。 */ get: async () => ({
      data: [...data.entries()].sort(/* 比较文档标识，使各次分页查询排序稳定。 */ ([a], [b]) => a.localeCompare(b)).filter(/* 只保留符合全部查询字段的文档。 */ ([, value]) => Object.entries(query).every(/* 将每个查询字段的期望值与文档实际字段核对。 */ ([k, v]) => (value as Record<string, unknown>)[k] === v)).slice(offset, offset + count).map(/* 返回文档副本，防止测试调用者修改存储中的对象。 */ ([, value]) => structuredClone(value)),
    }) }) }) }) }),
  })
  const db: CloudDatabase = {
    /** 从已提交集合读取，使用普通 SDK 响应格式。 */
    collection: () => collection(records, false),
    /** 复制版本号和数据快照，跟踪本次事务要写的文档。 */
    startTransaction: async (): Promise<CloudTransaction> => {
      const before = new Map(versions), snapshot = structuredClone(records), writes = new Set<string>()
      return {
        /** 在同一事务快照内打开集合并共用写集。 */
        collection: () => collection(snapshot, true, writes),
        /** 如写集未被并发修改，提交对应变更并更新版本。 */
        commit: async () => {
          if ([...writes].some(/* 对照事务开始时和当前的版本号识别并发写。 */ id => before.get(id) !== versions.get(id))) throw Object.assign(new Error('TRANSACTION_CONFLICT'), { code: 'DATABASE_TRANSACTION_CONFLICT' })
          for (const id of writes) { const row = snapshot.get(id); if (row) records.set(id, row); else records.delete(id); versions.set(id, ++revision) }
        },
        /** 丢弃私有事务快照，不触及已提交集合。 */
        rollback: async () => undefined,
      }
    },
  }
  return { db, /* 读取持久化原记录，以检查密文和索引写入。 */ raw: () => [...records.values()] }
}

void test('CloudBase persists encrypted records across instances, handles document-not-found and index deletion', /* 跨服务实例重读加密记录，并覆盖文档不存在和索引删除。 */ async () => {
  const fixture = database(), key = randomBytes(32).toString('hex')
  const first = new CloudBaseStore(fixture.db, key)
  assert.equal(await first.get('account', 'owner'), undefined)
  await first.put('account', 'owner', { name: 'private-owner', secret: 'private-value' })
  const second = new CloudBaseStore(fixture.db, key)
  assert.deepEqual(await second.list('account'), [{ name: 'private-owner', secret: 'private-value' }])
  assert.ok(!JSON.stringify(fixture.raw()).includes('private-value'))
  await assert.rejects(new CloudBaseStore(fixture.db, randomBytes(32).toString('hex')).get('account', 'owner'))
  await second.delete('account', 'owner')
  assert.deepEqual(await first.list('account'), [])
})

void test('CloudBase transaction failure rolls back records and indexes; competing insert cannot overwrite', /* 制造事务失败和并发插入，检查回滚后原记录与索引。 */ async () => {
  const fixture = database(), key = randomBytes(32).toString('hex'), store = new CloudBaseStore(fixture.db, key)
  await assert.rejects(store.transaction(/* 写入业务和审计记录后故意失败，验证两者一并回滚。 */ async () => {
    await store.put('account', 'owner', { name: 'owner' })
    await store.audit('test', 'must roll back', 'account')
    throw new Error('injected storage failure')
  }))
  assert.deepEqual(await store.list('account'), [])
  assert.deepEqual(await store.list('audit'), [])
  const other = new CloudBaseStore(fixture.db, key)
  const result = await Promise.allSettled([store.insert('otp', 'once', { n: 1 }), other.insert('otp', 'once', { n: 2 })])
  assert.equal(result.filter(/* 只统计真正插入成功的并发请求。 */ r => r.status === 'fulfilled' && r.value).length, 1)
  assert.equal(await other.insert('otp', 'once', { n: 3 }), false)
  assert.notDeepEqual(await store.get('otp', 'once'), { n: 3 })
})

void test('CloudBase scans beyond one provider page and propagates permission failures', /* 跨越一页数据读取，遇到权限错误时须向调用方报告。 */ async () => {
  const fixture = database(), store = new CloudBaseStore(fixture.db, randomBytes(32).toString('hex'))
  for (let i = 0; i < 105; i++) await store.put('event', String(i), { i })
  assert.equal((await store.list('event')).length, 105)
  const blocked: CloudDatabase = { ...fixture.db, /* 模拟云 SDK 权限不足，不得误判文档不存在。 */ collection: () => { throw new Error('PERMISSION_DENIED') } }
  await assert.rejects(new CloudBaseStore(blocked, randomBytes(32).toString('hex')).get('account', 'owner'), /PERMISSION_DENIED/)
  assert.throws(/* 用帮助 CMS 集合前缀构造统一后台存储，应拒绝跨模块复用。 */ () => new CloudBaseStore(fixture.db, randomBytes(32).toString('hex'), 'jx_help_cms'))
})

void test('CloudBase account index fence prevents snapshot write skew during uniqueness checks', /* 并发检查账号唯一性时，索引保护须阻止快照写偏差。 */ async () => {
  const fixture = database(), key = randomBytes(32).toString('hex')
  const first = new CloudBaseStore(fixture.db, key), second = new CloudBaseStore(fixture.db, key)
  await first.put('account', 'a', { name: 'a', email: '' })
  await first.put('account', 'b', { name: 'b', email: '' })
  /** 将查重和申请同一邮箱放到一个事务中。 */
  const assign = (store: CloudBaseStore, id: string) => store.transaction(/* 查询共享邮箱后尝试登记，用以检验并发唯一性。 */ async () => {
    const all = await store.list<{name:string;email:string}>('account')
    if (all.some(/* 匹配并发申请的相同邮箱。 */ a => a.email === 'shared@example.test')) throw new Error('email already used')
    await store.put('account', id, { name: id, email: 'shared@example.test' })
  })
  const outcomes = await Promise.allSettled([assign(first, 'a'), assign(second, 'b')])
  assert.equal(outcomes.filter(/* 统计成功结束的申请事务。 */ r => r.status === 'fulfilled').length, 1)
  assert.equal((await first.list<{email:string}>('account')).filter(/* 核对同一邮箱最终只对应一个账号。 */ a => a.email === 'shared@example.test').length, 1)
})

void test('public account sweeper deletes only expired temporary records, including older documents',async()=>{
  const fixture=database(),store=new CloudBaseStore(fixture.db,randomBytes(32).toString('hex'),'jx_public_accounts','user')
  const now=Date.now()
  await store.put('public-otp','old',{expires:now-1})
  await store.put('public-otp','active',{expires:now+1000})
  await store.put('public-rate','old',{until:now-1})
  await store.put('public-session','old',{expires:now-1})
  await store.put('public-user','person',{id:'person'})
  for(const kind of ['public-otp','public-rate','public-session'] as const) {
    await store.cleanAccountPage(kind,0,now)
    assert.equal(await store.get(kind,'old'),undefined)
  }
  assert.ok(await store.get('public-otp','active'))
  assert.ok(await store.get('public-user','person'))
})
