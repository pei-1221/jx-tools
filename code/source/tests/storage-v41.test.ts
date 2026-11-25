import test from 'node:test'
import assert from 'node:assert/strict'
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { createProject } from '../src/domain/project.ts'
import { upgradeReviewState, changeReviews } from '../src/domain/review-state.ts'
import { saveCleaningReviews } from '../src/cleaning/reviews.ts'
import { loadProject, saveProject } from '../src/domain/local-project.ts'
import { packProject, unpackProject } from '../src/domain/project-package.ts'

void test('local review migration is repeatable and package restore is independent of browser state', /* 重复迁移本地复核记录结果一致，备份恢复不依赖浏览器现状。 */ async () => {
  globalThis.indexedDB = new IDBFactory()
  const old = createProject(new TextEncoder().encode('name\nx'), 'a.csv', 'cleaning')
  const source = old.versions[0].id
  await saveCleaningReviews('jx:cleaning:reviews:' + JSON.stringify([old.id, source]), /* 将批次记录放入事务中的复核集合，观察持久化或回滚。 */ records => records.set('key', 'batch'))
  const migrated = await upgradeReviewState(old, true)
  assert.deepEqual(migrated.cleaningReviews, [{ sourceVersionId: source, entries: [['key', 'batch']] }])
  assert.deepEqual(await upgradeReviewState(old, true), migrated)
  assert.deepEqual((await upgradeReviewState(old, false)).cleaningReviews, [])
  const backups = await Promise.all([packProject(migrated), packProject(migrated, 'password')])
  globalThis.indexedDB = new IDBFactory()
  for (const [i, text] of backups.entries()) {
    const restored = await unpackProject(text, i ? 'password' : undefined)
    assert.deepEqual(restored, migrated)
  }
})

void test('project and review transactions reject stale revisions and roll back failed writes', /* 过期修订的项目及复核事务须拒绝，写入失败要回滚。 */ async () => {
  globalThis.indexedDB = new IDBFactory()
  const project = await upgradeReviewState(createProject(new TextEncoder().encode('name\nx'), 'a.csv', 'cleaning'), false)
  await saveProject(project, undefined)
  const reviewed = { ...changeReviews(project, project.versions[0].id, /* 将批次记录放入事务中的复核集合，观察持久化或回滚。 */ records => records.set('key', 'batch')), revision: 1 }
  await saveProject(reviewed, project)
  await assert.rejects(saveProject({ ...project, revision: 1 }, project), /保存失败|更新/)
  assert.deepEqual(await loadProject(), reviewed)
  const original = IDBObjectStore.prototype.put
  try {
    IDBObjectStore.prototype.put = /* 模拟浏览器存储配额耗尽，检查写入失败时能否回滚。 */ function () { throw new DOMException('Quota exceeded', 'QuotaExceededError') }
    await assert.rejects(saveProject({ ...reviewed, revision: 2, cleaningReviews: [] }, reviewed))
  } finally { IDBObjectStore.prototype.put = original }
  assert.deepEqual(await loadProject(), reviewed)
  const malformed = { ...reviewed, version: 99 }
  await assert.rejects(saveProject(malformed as typeof reviewed, reviewed))
  assert.deepEqual(await loadProject(), reviewed)
})
