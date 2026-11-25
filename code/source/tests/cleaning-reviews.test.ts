import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { DataVersion } from '../src/domain/project.ts'
import { reviewKey, reviewRowIdentity } from '../src/cleaning/reviews.ts'
import type { CleaningIssue, CleaningStep } from '../src/cleaning/types.ts'

void test('review identity follows a source row through cleaning, with a safe fallback for ambiguous rows', /* 核对标记跟随原行经过清洗，来源歧义时采用保守处理。 */ () => {
  const source: DataVersion = {
    id: 'source', label: 'source', sheetName: 'test', kind: 'source', rows: [],
    sourceRows: [2, 4, 4, 0, 7], date1904: false,
  }
  const derived: DataVersion = {
    ...source, id: 'derived', parentId: 'source', kind: 'cleaning', sourceRows: [4, 7, 0],
  }
  assert.equal(reviewRowIdentity(source, source)(5), reviewRowIdentity(derived, source)(2))
  assert.notEqual(reviewRowIdentity(source, source)(2), reviewRowIdentity(derived, source)(1))
  assert.notEqual(reviewRowIdentity(source, source)(4), reviewRowIdentity(derived, source)(3))
})

void test('review applies only to the same rule, cell and values, across regenerated check steps', /* 重新生成步骤后，复核状态只附于同规则、同单元格和相同值。 */ () => {
  const issue: CleaningIssue = {
    row: 4, inputRow: 3, column: 1, step: 2, message: '日期无效', original: '2024-13-08',
  }
  const rule: CleaningStep = { id: 'first', operation: 'date', columns: [1], dateInput: 'auto' }
  const original = issue.original
  const key = reviewKey(4, issue, rule, original)
  assert.equal(key, reviewKey(4, { ...issue, step: 1 }, {
    ...rule, id: 'regenerated', columns: [1, 2], checkOnly: true,
  }, original))
  assert.notEqual(key, reviewKey(4, issue, { ...rule, dateInput: 'excel' }, original))
  assert.notEqual(key, reviewKey(4, { ...issue, column: 2 }, rule, original))
  assert.notEqual(key, reviewKey(5, issue, rule, original))
  assert.notEqual(key, reviewKey(4, { ...issue, original: '2024-02-30' }, rule, original))
  assert.notEqual(key, reviewKey(4, issue, rule, '2024-02-30'))
})
