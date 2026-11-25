import test from 'node:test'
import assert from 'node:assert/strict'
import { read, utils } from 'xlsx'
import { attendanceExportTables } from '../src/domain/attendance-workbench/export-layout.ts'
import { dayCountHeaders } from '../src/domain/attendance-workbench/day-counts.ts'
import { defaultWorkspace } from '../src/domain/attendance-workbench/types.ts'
import { exportTables } from '../src/domain/spreadsheet.ts'

void test('export explanation preserves input, numbers and other sheets; includes nonzero exceptions and totals', /* 导出说明须覆盖非零异常及合计，并保留原输入、数值和其他工作表。 */ () => {
  const headers = ['工号', '姓名', '部门', ...dayCountHeaders, '待核对天数']
  const row = ['001', '示例', '测试', 22, 25.5, 1, 0, 0, 1, 0, 0, 0, 5, 0, 4.5, 0, 0]
  const exceptional = ['002', '示例乙', '测试', 22, 20, 2, 0, 1, 0, 1, 0, 0, 3, 1, 7, 2, 3]
  const total = ['总计', '', '', ...row.slice(3).map(/* 逐列加总常规和异常员工数据，校验报表合计。 */ (n, i) => Number(n) + Number(exceptional[i + 3]))]
  const dayRows = [headers, row, exceptional, total], before = structuredClone(dayRows)
  const args = { metadata: [['状态', '', '核对稿']], month: '2026-10', source: { layout: 'mapped' as const, employees: [], punches: [], issues: [], occupiedCells: 0 }, w: defaultWorkspace(), monthlyRows: [['工号']], summaryRows: [['工号']], detailRows: [['工号']], dayRows }
  const tables = attendanceExportTables(args), days = tables[3]
  assert.deepEqual(dayRows, before)
  assert.deepEqual(days.rows.slice(2).map(/* 去掉独立说明列后比较其余业务数据。 */ r => [...r.slice(0, 4), ...r.slice(5)]), before)
  assert.equal(days.rows[2][4], '说明')
  assert.equal(days.rows[3][4], '应出勤22天；实际出勤25.5天（含因公外出5天）；休息4.5天；休假1天（调休1天）。')
  assert.match(String(days.rows[4][4]), /休假2天（年假1天，病假1天）；登记旷工1天；待确认2个半天；待核对3天。/)
  assert.match(String(days.rows[5][4]), /应出勤44天；实际出勤45.5天/)
  const book = read(exportTables(tables), { type: 'array', cellStyles: true })
  const restored = utils.sheet_to_json(book.Sheets['天数统计'], { header: 1 }) as unknown[][]
  assert.equal(restored[3][4], days.rows[3][4])
  assert.equal(book.Sheets['天数统计']['!ref'], 'A1:R6')
  assert.ok(book.Sheets['天数统计']['!rows']![4].hpt! >= 38)
})
