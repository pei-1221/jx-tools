import assert from 'node:assert/strict'
import test from 'node:test'
import { compareCleaningPreview } from '../src/cleaning/comparison.ts'
import { runCleaning } from '../src/cleaning/engine.ts'
import { resultVersion } from '../src/domain/project.ts'
import type { DataVersion } from '../src/domain/project.ts'
import type { Cell } from '../src/domain/spreadsheet.ts'
import type { CleaningStep } from '../src/cleaning/types.ts'

/** 用二维清洗样例创建带源行号的数据版本。 */
function input(rows: Cell[][]): DataVersion {
  return {
    id: 'source',
    label: 'source',
    sheetName: 'Sheet1',
    kind: 'source',
    rows,
    sourceRows: rows.slice(1).map(/* 将数据数组索引换算成含表头的工作表行号。 */ (_, index) => index + 2),
    date1904: false,
  }
}

/** 运行并保存清洗步骤，供后续版本差异对照。 */
function saved(input: DataVersion, steps: CleaningStep[]) {
  const computed = runCleaning(input, steps)
  const result = {
    ...resultVersion(input, 'cleaning', computed.rows, 'cleaning', { pipeline: steps }, '确认'),
    sourceRows: computed.sourceRows,
  }
  return { computed, result }
}

const date: CleaningStep = {
  id: 'date',
  operation: 'date',
  columns: [0],
  format: 'YYYY-MM-DD',
}
const name: CleaningStep = { id: 'name', operation: 'removeSpaces', columns: [1] }

void test('date then name compares with committed dates and counts only new name changes', /* 先整理日期再整理姓名时，使用已保存日期，只统计新姓名改动。 */ () => {
  const source = input([
    ['日期', '姓名'],
    [45294, '张 三'],
    ['2024/01/04', '李四'],
    ['2024-13-08', '周 九'],
    [null, '钱七'],
  ])
  const previous = saved(source, [date])
  const candidate = runCleaning(source, [date, name])
  const unchanged = structuredClone(previous.result)
  const comparison = compareCleaningPreview(source, candidate, previous.result, previous.computed)

  assert.equal(candidate.changedRows, 3)
  assert.equal(comparison.changedRows.length, 2)
  assert.equal(comparison.unchangedCount, 2)
  assert.deepEqual(comparison.allRows[0].cells, ['2024-01-03', '张 三'])
  assert.deepEqual(comparison.allRows[0].result, ['2024-01-03', '张三'])
  assert.deepEqual([...comparison.allRows[0].changed], [1])
  assert.deepEqual([...comparison.allRows[2].changed], [1])
  assert.equal(comparison.issueRows.length, 1)
  assert.equal(comparison.issueRows[0].cells?.[0], '2024-13-08')
  assert.equal(comparison.issueRows[0].result?.[0], '2024-13-08')
  assert.deepEqual(previous.result, unchanged)
  assert.equal(source.rows[1][0], 45294)

  const noChanges = compareCleaningPreview(
    source,
    previous.computed,
    previous.result,
    previous.computed
  )
  assert.equal(noChanges.changedRows.length, 0)
  assert.equal(noChanges.unchangedCount, 4)
})

void test('previous deletion is not shown or counted again when processing a different column', /* 处理其他列时，之前的删除不得再次展示或计数。 */ () => {
  const source = input([
    ['日期', '姓名'],
    [45294, '张 三'],
    [null, null],
    [45294, '张 三'],
    [45295, '李 四'],
  ])
  const remove: CleaningStep = { id: 'empty', operation: 'removeEmptyRows', columns: [0, 1] }
  const deduplicate: CleaningStep = {
    id: 'dedup',
    operation: 'deduplicate',
    columns: [0, 1],
    keep: 'first',
  }
  const steps = [date, remove, deduplicate]
  const previous = saved(source, steps)
  const comparison = compareCleaningPreview(
    source,
    runCleaning(source, [...steps, name]),
    previous.result,
    previous.computed
  )
  assert.deepEqual(
    comparison.allRows.map(/* 提取变化所对应的输入行位置。 */ (row) => row.inputIndex),
    [1, 4]
  )
  assert.deepEqual(
    comparison.allRows.map(/* 取出真实源行号，用于验证删除或纠正后的定位。 */ (row) => row.sourceRow),
    [2, 5]
  )
  assert.equal(comparison.removedRows, 0)
  assert.equal(comparison.addedRows, 0)
  assert.equal(comparison.changedRows.length, 2)
  assert.equal(comparison.allRows[1].cells?.[1], '李 四')
  assert.equal(comparison.allRows[1].result?.[1], '李四')
})

void test('editing keep-first to keep-last restores and removes the correct input records', /* 从保留首条改成保留末条时，恢复和删除正确的原记录。 */ () => {
  const source = input([
    ['编号', '姓名'],
    [1, '甲'],
    [1, '乙'],
    [2, '丙'],
  ])
  const first: CleaningStep = { id: 'dedup', operation: 'deduplicate', columns: [0], keep: 'first' }
  const previous = saved(source, [first])
  const comparison = compareCleaningPreview(
    source,
    runCleaning(source, [{ ...first, keep: 'last' }]),
    previous.result,
    previous.computed
  )
  assert.deepEqual(
    comparison.allRows.map(/* 提取变化所对应的输入行位置。 */ (row) => row.inputIndex),
    [1, 2, 3]
  )
  assert.equal(comparison.allRows[0].result, undefined)
  assert.equal(comparison.allRows[1].cells, undefined)
  assert.deepEqual(comparison.allRows[1].result, [1, '乙'])
  assert.equal(comparison.changedRows.length, 2)
  assert.equal(comparison.removedRows, 1)
  assert.equal(comparison.addedRows, 1)
})

void test('existing mark columns remain unchanged while adding or removing a mark field is counted', /* 保留已有标记列，统计新增或移除标记字段。 */ () => {
  const source = input([
    ['编号', '姓名'],
    [1, '张 三'],
    [1, '张 三'],
    [2, '李 四'],
  ])
  const mark: CleaningStep = { id: 'mark', operation: 'markDuplicates', columns: [0] }
  const previous = saved(source, [mark])
  const comparison = compareCleaningPreview(
    source,
    runCleaning(source, [mark, name]),
    previous.result,
    previous.computed
  )
  assert.deepEqual(comparison.beforeHeaders, ['编号', '姓名', '重复标记'])
  assert.deepEqual(comparison.afterHeaders, ['编号', '姓名', '重复标记'])
  assert.deepEqual(
    comparison.allRows.map(/* 将变化列集合展开，以核对哪些字段需要高亮。 */ (row) => [...row.changed]),
    [[1], [1], [1]]
  )
  assert.equal(comparison.allRows[0].cells?.[2], '重复')
  assert.equal(comparison.allRows[0].result?.[2], '重复')

  const removed = compareCleaningPreview(
    source,
    runCleaning(source, []),
    previous.result,
    previous.computed
  )
  assert.equal(removed.changedRows.length, 3)
  assert.deepEqual(removed.afterHeaders, ['编号', '姓名'])
  const added = compareCleaningPreview(source, previous.computed)
  assert.equal(added.changedRows.length, 3)
})

void test('zero or repeated source numbers use verified replay positions after deduplication', /* 遇到零或重复源行号时，去重后按可验证的回放位置对齐。 */ () => {
  for (const origins of [
    [0, 0, 0],
    [8, 8, 8],
  ]) {
    const source = input([
      ['编号', '姓名'],
      [1, '张 三'],
      [1, '张 三'],
      [2, '李 四'],
    ])
    source.sourceRows = origins
    const dedup: CleaningStep = { id: 'dedup', operation: 'deduplicate', columns: [0] }
    const previous = saved(source, [dedup])
    const comparison = compareCleaningPreview(
      source,
      runCleaning(source, [dedup, name]),
      previous.result,
      previous.computed
    )
    assert.deepEqual(
      comparison.allRows.map(/* 提取变化所对应的输入行位置。 */ (row) => row.inputIndex),
      [1, 3]
    )
    assert.deepEqual(comparison.allRows[1].cells, [2, '李 四'])
    assert.deepEqual(comparison.allRows[1].result, [2, '李四'])

    previous.result.rows = structuredClone(previous.result.rows)
    previous.result.rows[1][1] = '旧版不同结果'
    assert.throws(
      /** 用来源无法安全对齐的旧结果执行对比，检查拒绝条件。 */
      () =>
        compareCleaningPreview(
          source,
          runCleaning(source, [name]),
          previous.result,
          previous.computed
        ),
      /来源行/
    )
  }
})

void test('uses exact saved values for older results with valid origins instead of replacing them with replay', /* 旧结果有可靠来源时应读取其真实保存值。 */ () => {
  const source = input([
    ['日期', '姓名'],
    [45294, '张 三'],
  ])
  const previous = saved(source, [date])
  previous.result.rows = [
    ['日期', '姓名'],
    ['2024/01/03', '张 三'],
  ]
  const comparison = compareCleaningPreview(
    source,
    runCleaning(source, [date, name]),
    previous.result,
    previous.computed
  )
  assert.equal(comparison.allRows[0].cells?.[0], '2024/01/03')
  assert.deepEqual([...comparison.allRows[0].changed], [0, 1])
})

void test('first preview includes every input record, and editing a plan with no remaining rows can restore them', /* 首次预览须包含全部输入，编辑已清空结果的方案仍能恢复记录。 */ () => {
  const source = input([
    ['日期', '姓名'],
    [null, null],
    [null, null],
  ])
  const remove: CleaningStep = { id: 'remove', operation: 'removeEmptyRows', columns: [0, 1] }
  const previous = saved(source, [remove])
  const first = compareCleaningPreview(source, previous.computed)
  assert.equal(first.allRows.length, 2)
  assert.equal(first.removedRows, 2)
  const again = compareCleaningPreview(
    source,
    previous.computed,
    previous.result,
    previous.computed
  )
  assert.equal(again.allRows.length, 0)
  const restored = compareCleaningPreview(
    source,
    runCleaning(source, []),
    previous.result,
    previous.computed
  )
  assert.equal(restored.addedRows, 2)
  assert.equal(restored.changedRows.length, 2)
})

void test('upstream totals and already deleted errors do not reappear in the current comparison', /* 当前对比中排除上游合计及之前已删除的错误。 */ () => {
  const source = input([
    ['日期', '姓名'],
    ['2024-13-08', '甲'],
    ['2024-13-08', '甲'],
    ['总计', 2],
  ])
  source.footerRows = 1
  const dedup: CleaningStep = { id: 'dedup', operation: 'deduplicate', columns: [0] }
  const previous = saved(source, [date, dedup])
  const comparison = compareCleaningPreview(
    source,
    runCleaning(source, [date, dedup, name]),
    previous.result,
    previous.computed
  )
  assert.equal(comparison.allRows.length, 1)
  assert.equal(comparison.issues.length, 1)
  assert.equal(comparison.changedRows.length, 0)
  assert.equal(comparison.issueRows[0].sourceRow, 2)
})
