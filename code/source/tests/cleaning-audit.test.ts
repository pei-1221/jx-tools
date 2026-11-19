import assert from 'node:assert/strict'
import test from 'node:test'
import { cleaningAudit } from '../src/cleaning/audit.ts'
import { newStep } from '../src/cleaning/catalog.ts'
import { runCleaning } from '../src/cleaning/engine.ts'
import { inspectCleaning } from '../src/cleaning/inspection.ts'
import type { DataVersion } from '../src/domain/project.ts'

void test('audit aligns new findings to the original row after a prior deduplication', /* 先去重再检查时，新问题须指回原始行。 */ () => {
  const source: DataVersion = {
    id: 'source', label: 'source', sheetName: 'Sheet1', kind: 'source', date1904: false,
    rows: [['编号', '日期'], ['01', '2024/1/1'], ['01', '2024/1/1'], ['02', '2024-13-08']],
    sourceRows: [2, 3, 4],
  }
  const steps = [newStep('deduplicate', [0, 1])]
  const saved = runCleaning(source, steps)
  const current: DataVersion = { ...source, id: 'result', rows: saved.rows, sourceRows: saved.sourceRows }
  const audit = cleaningAudit(source, current, inspectCleaning(current, [], 2), saved, steps, /* 使用恒等行映射，使审计回归只考察发现归属和去重。 */ (row) => row)
  assert.equal(audit.length, 1)
  assert.equal(audit[0].issue.row, 4)
  assert.equal(audit[0].issue.inputRow, 3)
  assert.equal(audit[0].extraStep?.checkOnly, true)
})

void test('audit collapses duplicate findings and omits failures for values already replaced or deleted', /* 同一问题只展示一次，已替换或删除的值不再报错。 */ () => {
  const source: DataVersion = {
    id: 'source', label: 'source', sheetName: 'Sheet1', kind: 'source', date1904: false,
    rows: [['编号', '日期'], ['01', '2024-13-08'], ['02', '2024-02-30'], ['03', '2024-02-30']],
    sourceRows: [2, 3, 4],
  }
  const steps = [
    { ...newStep('date', [1]), checkOnly: true },
    { ...newStep('replace', [1]), value: '2024-13-08', replacement: '2024-12-08' },
    newStep('deduplicate', [1]),
  ]
  const saved = runCleaning(source, steps)
  const current: DataVersion = { ...source, id: 'result', rows: saved.rows, sourceRows: saved.sourceRows }
  const audit = cleaningAudit(source, current, inspectCleaning(current, [], 2), saved, steps, /* 使用恒等行映射，使审计回归只考察发现归属和去重。 */ (row) => row)
  assert.equal(audit.length, 1)
  assert.equal(audit[0].issue.row, 3)
  assert.equal(audit[0].extraStep, undefined)
})
