import assert from 'node:assert/strict'
import test from 'node:test'
import { inspectCleaningRows } from '../src/domain/cleaning-review.ts'
import { cleanVersion } from '../src/domain/project.ts'
import type { DataVersion } from '../src/domain/project.ts'

void test('cleaning inspection distinguishes invalid dates, spaces, duplicate rows and preserved blanks', /* 检查日期错误、空格、重复行及应保留的空值。 */ () => {
  const rows = [
    ['工号', '日期', '备注'],
    [' A ', '2026/10/32', null],
    ['B', '2026-10-12', ''],
    ['B', '2026-10-12', ''],
  ]
  const before = structuredClone(rows),
    review = inspectCleaningRows(rows)
  assert.deepEqual(rows, before)
  assert.equal(review.spaces.length, 1)
  assert.equal(review.duplicates.length, 1)
  assert.equal(review.blanks, 3)
  assert.deepEqual(review.dates, [{ row: 1, column: 1, value: '2026/10/32' }])
  const input: DataVersion = {
    id: 'x',
    label: 'x',
    kind: 'source',
    sheetName: 'Sheet1',
    date1904: false,
    rows,
    sourceRows: [2, 3, 4],
  }
  const simple = cleanVersion(input, { trimColumn: 0, deduplicate: false }, [], '')
  assert.equal(inspectCleaningRows(simple.rows).dates.length, 1)
  const fixed = cleanVersion(
    input,
    { trimColumn: 0, deduplicate: false },
    [{ row: 1, column: 1, value: '2026-10-12' }],
    '核对日期'
  )
  assert.equal(inspectCleaningRows(fixed.rows).dates.length, 0)
  assert.equal(fixed.rows.length, 4)
  assert.deepEqual(input.rows, before)
})
