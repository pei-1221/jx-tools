import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { cleaningGuide } from '../src/cleaning/guide-document.ts'
import type { HelpDocument } from '../src/help-admin/model.ts'

void test('两份指南分别保存、发布和回退，旧考勤键继续生效', /* 验证两份指南分别保存、发布和回退，旧考勤键继续生效。 */ async () => {
  const records = new Map<string, Record<string, unknown>>()
  /** 构建区分事务与普通查询的内存集合。 */
  function collection(rows: typeof records, transaction = false) {
    return {
      doc: /* 按编号访问测试文档。 */ (id: string) => ({
        get: /* 模拟云端事务与普通读取的返回结构。 */ async () => ({ data: transaction ? rows.get(id) ?? null : rows.has(id) ? [rows.get(id)] : [] }),
        set: /* 将测试文档的副本写入集合。 */ async (value: Record<string, unknown>) => { rows.set(id, structuredClone(value)) },
      }),
      where: /* 生成按记录类型过滤的查询。 */ ({ kind }: { kind: string }) => ({
        orderBy: /* 提供测试用排序接口。 */ () => ({ limit: /* 提供测试用查询条数接口。 */ () => ({ get: /* 返回所需类型的指南记录。 */ async () => ({ data: [...rows.values()].filter(/* 仅保留请求指定的记录类型。 */ row => row.kind === kind) }) }) }),
      }),
    }
  }
  const database = {
    collection: /* 打开共享的测试数据集合。 */ () => collection(records),
    startTransaction: /* 隔离待提交记录以模拟事务。 */ async () => {
      const pending = new Map(records)
      return { collection: /* 读取当前事务自己的数据视图。 */ () => collection(pending, true), rollback: /* 回滚时丢弃未提交副本。 */ async () => {},
        commit: /* 提交时合并暂存文档。 */ async () => { for (const [id, value] of pending) records.set(id, value) } }
    },
  }
  const actor = { uid: 'editor', isAnonymous: false }
  const app = { database: /* 返回独立测试数据库。 */ () => database, auth: /* 构建测试身份接口。 */ () => ({ getUserInfo: /* 返回当前模拟用户身份。 */ () => actor }) }
  const hook = registerHooks({ /* 仅在测试中替换云端模块依赖。 */ resolve(specifier, context, next) {
    if (specifier === '@cloudbase/node-sdk') return { url: 'data:text/javascript,export default globalThis.jxModuleTest', shortCircuit: true }
    return next(specifier, context)
  } })
  const previous = [process.env.HELP_ENV_ID, process.env.HELP_ADMIN_UIDS]
  try {
    Object.defineProperty(globalThis, 'jxModuleTest', { value: { init: /* 初始化测试云服务应用。 */ () => app }, configurable: true })
    process.env.HELP_ENV_ID = 'local-test'
    process.env.HELP_ADMIN_UIDS = 'editor'
    const { main } = await import('../src/help-admin/server/index.ts')
    const call = /* 向统一入口提交模块操作。 */ (action: string, fields: Record<string, unknown> = {}) => main({ action, ...fields })
    const publicRead = /* 模拟读者端按模块读取已发布指南。 */ (guide?: string) => main({ httpMethod: 'GET', queryStringParameters: { guide } })
    const attendance: HelpDocument = { schema: 1, categories: [{ id: 'cat', title: '考勤' }], articles: [
      { id: 'item', categoryId: 'cat', title: '原考勤正文', steps: [{ id: 's', title: '说明', text: '读正文', image: '' }], related: [], result: '' },
    ] }
    assert.equal((await call('save', { revision: 0, document: attendance })).ok, true)
    assert.equal((await call('publish', { revision: 1, note: '保留原考勤' })).ok, true)
    const original = (await publicRead()).body
    assert.equal((await call('cleaning:save', { revision: 0, document: cleaningGuide })).ok, true)
    assert.equal((await publicRead('cleaning')).statusCode, 404)
    assert.equal((await call('cleaning:publish', { revision: 1, note: '初次发布' })).ok, true)
    const first = JSON.parse((await publicRead('cleaning')).body!)
    assert.equal(first.guide, 'cleaning')
    const updated = structuredClone(cleaningGuide)
    updated.articles[0].title = '第二版清洗说明'
    assert.equal((await call('cleaning:save', { revision: 2, document: updated })).ok, true)
    assert.equal((await call('cleaning:save', { revision: 2, document: cleaningGuide })).ok, false)
    assert.equal(JSON.parse((await publicRead('cleaning')).body!).version, first.version)
    assert.equal((await call('cleaning:publish', { revision: 3, note: '更新清洗' })).ok, true)
    assert.equal(JSON.parse((await publicRead('cleaning')).body!).document.articles[0].title, updated.articles[0].title)
    assert.equal((await call('cleaning:rollback', { revision: 4, note: '跨指南', version: JSON.parse(original!).version })).ok, false)
    assert.equal((await call('cleaning:rollback', { revision: 4, note: '恢复初版', version: first.version })).ok, true)
    assert.deepEqual(JSON.parse((await publicRead('cleaning')).body!).document, first.document)
    assert.equal(((await call('cleaning:history')).data as unknown[]).length, 3)
    assert.equal(((await call('history')).data as unknown[]).length, 1)
    assert.equal((await publicRead()).body, original)
    actor.uid = ''
    assert.equal((await call('cleaning:read')).ok, false)
  } finally {
    hook.deregister()
    Reflect.deleteProperty(globalThis, 'jxModuleTest')
    for (const [i,key] of ['HELP_ENV_ID','HELP_ADMIN_UIDS'].entries()) {
      if (previous[i] === undefined) delete process.env[key]
      else process.env[key] = previous[i]
    }
  }
})
