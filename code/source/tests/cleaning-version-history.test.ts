import assert from 'node:assert/strict'
import test from 'node:test'
import { cleaningVersionHistory } from '../src/cleaning/version-history.ts'
import type { CleaningStep } from '../src/cleaning/types.ts'
import type { DataVersion } from '../src/domain/project.ts'

const trim: CleaningStep = { id: 'trim', operation: 'trim', columns: [0] }
const date: CleaningStep = { id: 'date', operation: 'date', columns: [1] }
const deduplicate: CleaningStep = { id: 'duplicate', operation: 'deduplicate', columns: [0, 1] }
const source: DataVersion = {
  id: 'source', label: '原表', sheetName: 'Sheet3', kind: 'source', rows: [], sourceRows: [], date1904: false,
}

/** 创建带父版本及流水线来源信息的历史清洗结果。 */
function saved(id: string, pipeline: CleaningStep[], parentId = source.id): DataVersion {
  return {
    ...source, id, label: '清洗结果', parentId, kind: 'cleaning',
    operation: { module: 'cleaning', config: { pipeline }, reason: '' },
  }
}

void test('saved steps use the actual batch number and keep an unchanged prefix', /* 已保存步骤使用真实批次号，保留未变更的前缀。 */ () => {
  const history = cleaningVersionHistory([
    { data: source, number: 3 },
    { data: saved('first', [trim]), number: 5 },
    { data: saved('second', [trim, date, deduplicate]), number: 7 },
    { data: saved('third', [trim, deduplicate, date]), number: 8 },
    { data: saved('branch', [date], 'first'), number: 9 },
  ])
  assert.deepEqual(history.map(/* 提取各批次步骤及其标识，核对版本链与未变前缀。 */ ({ stepVersions }) => stepVersions), [[], [5], [5, 7, 7], [5, 8, 8], [9]])
  assert.deepEqual(history.map(/* 提取各批次步骤及其标识，核对版本链与未变前缀。 */ ({ savedSteps }) => savedSteps.map(/* 提取各批次步骤及其标识，核对版本链与未变前缀。 */ ({ id }) => id)),
    [[], ['trim'], ['date', 'duplicate'], ['duplicate', 'date'], ['date']])
  assert.equal(history[2].label, '已执行 2 个步骤')
})

void test('manual results without a recorded pipeline get a short label', /* 缺少历史流水线的手动结果使用简短标签。 */ () => {
  const data = { ...saved('legacy', []), label: '人工修正结果 · Sheet3', operation: undefined }
  const [entry] = cleaningVersionHistory([{ data, number: 4 }])
  assert.equal(entry.label, '人工修正结果')
  assert.deepEqual(entry.savedSteps, [])
})
