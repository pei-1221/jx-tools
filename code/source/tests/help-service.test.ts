import { test } from 'node:test'
import assert from 'node:assert/strict'
import { HelpService, type HelpStore, type Transaction } from '../src/help-admin/server/service.ts'
import type { HelpDocument, HelpRevision, HelpState } from '../src/help-admin/model.ts'
const doc: HelpDocument = { schema: 1, categories: [{ id: 'c', title: '分类' }], articles: [{ id: 'a', categoryId: 'c', title: '问题', steps: [{ id: 's', title: '步骤', text: '说明', image: '' }], result: '', related: [] }] }
/** 构造可注入提交故障的内存帮助库与服务。 */
function fixture() {
  let state: HelpState | null = null, revisions: HelpRevision[] = [], fail = false
  const store: HelpStore = {
    /** 读取草稿副本供测试对照，避免修改原状态。 */
    state: async () => structuredClone(state), /* 查询指定修订，查不到时返回空值。 */ revision: async id => revisions.find(/* 仅匹配相同修订号。 */ r => r.id === id) ?? null,
    /** 返回本次测试保存的完整修订历史。 */
    revisions: async () => revisions, /* 模拟未登记图片资源。 */ asset: async () => null,
    /** 暂存事务内的草稿和修订，仅成功时应用到内存存储。 */
    transaction: async <T>(work: (tx: Transaction) => Promise<T>) => {
      let staged = structuredClone(state); const stagedRevisions = [...revisions]
      const result = await work({ /* 读取事务中的暂存草稿。 */ state: async () => staged, /* 替换事务内的草稿副本。 */ putState: async next => { staged = next }, /* 查询指定修订，查不到时返回空值。 */ revision: async id => revisions.find(/* 仅匹配相同修订号。 */ r => r.id === id) ?? null, /* 在暂存修订列表中追加版本记录。 */ putRevision: async rev => { stagedRevisions.push(rev) } })
      if (fail) throw Error('模拟事务失败')
      state = staged; revisions = stagedRevisions; return result
    },
  }
  return { service: new HelpService(store, new Set(), new Set(['admin'])), /* 设置故障标记，使下一次模拟提交失败。 */ fail: () => { fail = true } }
}
const actor = { uid: 'admin', anonymous: false }
void test('help writes require trusted administrator identity, including reads of drafts', /* 管理操作和草稿读取都须验证可信管理员身份。 */ async () => {
  const { service } = fixture()
  for (const denied of [{ uid: '', anonymous: false }, { uid: 'admin', anonymous: true }, { uid: 'user', anonymous: false }]) {
    await assert.rejects(service.save(denied, 0, doc), /管理员/)
    await assert.rejects(service.read(denied), /管理员/)
    await assert.rejects(service.readerState(denied), /管理员/)
    await assert.rejects(service.publish(denied, 0, '发布'), /管理员/)
    await assert.rejects(service.history(denied), /管理员/)
  }
})
void test('draft isolation, revision conflict, publish and rollback preserve history', /* 核对草稿隔离、修订冲突、发布和回退的历史保留。 */ async () => {
  const { service } = fixture()
  await service.save(actor, 0, doc)
  assert.equal(await service.publicVersion(), null)
  await assert.rejects(service.save(actor, 0, doc), /其他页面/)
  const first = await service.publish(actor, 1, '首次发布')
  const changed = structuredClone(doc); changed.articles[0].title = '新问题'
  assert.equal((await service.readerState(actor)).published, null)
  await service.save(actor, 2, changed)
  const view = await service.readerState(actor)
  assert.equal(view.published?.articles[0].title, '问题')
  assert.equal(view.state?.draft.articles[0].title, '新问题')
  assert.equal((await service.publicVersion())?.document.articles[0].title, '问题')
  await service.publish(actor, 3, '第二次发布')
  await service.publish(actor, 4, '恢复原文', first.publishedId!)
  assert.equal((await service.publicVersion())?.document.articles[0].title, '问题')
  assert.equal((await service.history(actor)).length, 3)
})
void test('transaction failure and invalid asset leave published content unchanged', /* 事务失败或图片无效时，保留当前已发布正文。 */ async () => {
  const { service, fail } = fixture()
  await service.save(actor, 0, doc); const first = await service.publish(actor, 1, '发布')
  const bad = structuredClone(doc); bad.articles[0].steps[0].image = 'asset:12345678-1234-1234-1234-123456789abc'
  await assert.rejects(service.save(actor, 2, bad), /图片/)
  fail(); await assert.rejects(service.publish(actor, 2, '失败'), /事务失败/)
  assert.equal((await service.read(actor))?.publishedId, first.publishedId)
  assert.equal((await service.history(actor)).length, 1)
})
