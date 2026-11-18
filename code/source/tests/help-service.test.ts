import { test } from 'node:test'
import assert from 'node:assert/strict'
import { HelpService, type HelpStore, type Transaction } from '../src/help-admin/server/service.ts'
import type { HelpDocument, HelpRevision, HelpState } from '../src/help-admin/model.ts'
const doc: HelpDocument = { schema: 1, categories: [{ id: 'c', title: '分类' }], articles: [{ id: 'a', categoryId: 'c', title: '问题', steps: [{ id: 's', title: '步骤', text: '说明', image: '' }], result: '', related: [] }] }
function fixture() {
  let state: HelpState | null = null, revisions: HelpRevision[] = [], fail = false
  const store: HelpStore = {
    state: async () => structuredClone(state), revision: async id => revisions.find(r => r.id === id) ?? null,
    revisions: async () => revisions, asset: async () => null,
    transaction: async <T>(work: (tx: Transaction) => Promise<T>) => {
      let staged = structuredClone(state); const stagedRevisions = [...revisions]
      const result = await work({ state: async () => staged, putState: async next => { staged = next }, revision: async id => revisions.find(r => r.id === id) ?? null, putRevision: async rev => { stagedRevisions.push(rev) } })
      if (fail) throw Error('模拟事务失败')
      state = staged; revisions = stagedRevisions; return result
    },
  }
  return { service: new HelpService(store, new Set(), new Set(['admin'])), fail: () => { fail = true } }
}
const actor = { uid: 'admin', anonymous: false }
void test('help writes require trusted administrator identity, including reads of drafts', async () => {
  const { service } = fixture()
  for (const denied of [{ uid: '', anonymous: false }, { uid: 'admin', anonymous: true }, { uid: 'user', anonymous: false }]) {
    await assert.rejects(service.save(denied, 0, doc), /管理员/)
    await assert.rejects(service.read(denied), /管理员/)
    await assert.rejects(service.publish(denied, 0, '发布'), /管理员/)
    await assert.rejects(service.history(denied), /管理员/)
  }
})
void test('draft isolation, revision conflict, publish and rollback preserve history', async () => {
  const { service } = fixture()
  await service.save(actor, 0, doc)
  assert.equal(await service.publicVersion(), null)
  await assert.rejects(service.save(actor, 0, doc), /其他页面/)
  const first = await service.publish(actor, 1, '首次发布')
  const changed = structuredClone(doc); changed.articles[0].title = '新问题'
  await service.save(actor, 2, changed)
  assert.equal((await service.publicVersion())?.document.articles[0].title, '问题')
  await service.publish(actor, 3, '第二次发布')
  await service.publish(actor, 4, '恢复原文', first.publishedId!)
  assert.equal((await service.publicVersion())?.document.articles[0].title, '问题')
  assert.equal((await service.history(actor)).length, 3)
})
void test('transaction failure and invalid asset leave published content unchanged', async () => {
  const { service, fail } = fixture()
  await service.save(actor, 0, doc); const first = await service.publish(actor, 1, '发布')
  const bad = structuredClone(doc); bad.articles[0].steps[0].image = 'asset:12345678-1234-1234-1234-123456789abc'
  await assert.rejects(service.save(actor, 2, bad), /图片/)
  fail(); await assert.rejects(service.publish(actor, 2, '失败'), /事务失败/)
  assert.equal((await service.read(actor))?.publishedId, first.publishedId)
  assert.equal((await service.history(actor)).length, 1)
})
