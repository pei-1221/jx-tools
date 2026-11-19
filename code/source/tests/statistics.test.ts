import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { importWorkbook, readWorksheet, exportWorksheet } from '../src/domain/spreadsheet.ts'
import { summarizeRows } from '../src/domain/statistics.ts'

void test('D0 statistics matches manual totals and survives XLSX export', /* 统计结果与人工合计相同，导出工作簿后再次核验。 */ () => {
  const bytes = readFileSync(new URL('../docs/acceptance/d0/statistics.csv', import.meta.url))
  const workbook = importWorkbook(bytes, 'statistics.csv')
  const result = summarizeRows(readWorksheet(workbook, workbook.SheetNames[0]), 0, 1)
  assert.deepEqual(result, [
    ['部门', '金额合计', '记录条数'],
    ['行政', 90, 2], ['运营', 50, 2], ['财务', 50, 1], ['总计', 190, 5],
  ])
  const restored = importWorkbook(exportWorksheet(result, '分组汇总'), 'statistics.xlsx')
  assert.deepEqual(readWorksheet(restored, '分组汇总'), result)
})

void test('decimal sum is exact and invalid amounts do not become zero', /* 十进制精确求和，无效金额不能被当作零。 */ () => {
  assert.deepEqual(summarizeRows([['组', '金额'], ['A', '0.1'], ['A', '.2'], ['B', -0.3]], 0, 1).slice(1), [
    ['A', 0.3, 2], ['B', -0.3, 1], ['总计', 0, 3],
  ])
  assert.throws(/* 非数值金额不能作为零参与统计。 */ () => summarizeRows([['组', '金额'], ['A', '错误']], 0, 1), /第 2 行金额/)
  assert.throws(/* 超出允许精度的金额应报告错误。 */ () => summarizeRows([['组', '金额'], ['A', '1234567890123456']], 0, 1), /精度/)
})
