import { metricMatrix } from '../src/domain/attendance-workbench/report-metrics.ts'
import { summaryColumnIndices } from '../src/attendance/presentation.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { readAttendanceSource } from '../src/domain/attendance-workbench/source.ts'
import { calculateWorkbench } from '../src/domain/attendance-workbench/calculate.ts'
import { defaultWorkspace } from '../src/domain/attendance-workbench/types.ts'
import { makeAttendanceReports } from '../src/domain/attendance-workbench/reports.ts'
import { describeDayChange } from '../src/attendance/save-receipt.ts'
import { hours } from '../src/domain/attendance-workbench/time.ts'
import type { DataVersion } from '../src/domain/project.ts'
const rows = JSON.parse(readFileSync(new URL('./fixtures/attendance-blocks.json', import.meta.url), 'utf8'))
const input: DataVersion = { id: 'sample', kind: 'source', sheetName: 'Sheet1', label: 'sample', rows, sourceRows: rows.slice(1).map((_: unknown, i: number) => i + 2), date1904: false }
const mapping = { shape: 'punches' as const, employee: -1, date: -1, stamp: -1, arrival: -1, departure: -1 }
const source = readAttendanceSource(input, '2026-10', mapping), workspace = defaultWorkspace(true)
const days = calculateWorkbench(source, '2026-10', workspace)

void test('save receipt reports actual business/clock changes without inventing recognized work or mutating results', () => {
  const before = days.find(day => !day.pending && !day.rest && day.workedSeconds === 7 * 3600)!
  assert.ok(before)
  const after = calculateWorkbench(source, '2026-10', { ...workspace, supplements: [{ id: 'out', employee: before.employee, date: before.date, type: '外出', start: '09:00', end: '18:00', reason: '已核实' }] }).find(day => day.employee === before.employee && day.date === before.date)!
  const copy = structuredClone({ before, after })
  const receipt = describeDayChange(before, after, '匿名员工')
  assert.equal(receipt.employee, before.employee)
  assert.equal(receipt.date, before.date)
  assert.ok(receipt.lines.includes('因公外出：0h → 7h'))
  assert.ok(receipt.lines.includes('打卡记录工时：7h → 0h'))
  assert.equal(receipt.lines.some(line => line.startsWith('认可工时')), false)
  assert.deepEqual({ before, after }, copy)
  assert.deepEqual(describeDayChange(before, before, '匿名员工').lines, ['记录已保存；当日状态及工时数值未改变。'])
})
void test('filtered employee totals cover all their dates and accumulate seconds instead of displayed rounded values', () => {
  const employees = source.employees.slice(0, 2), ids = new Set(employees.map(e => e.id)), selected = days.filter(d => ids.has(d.employee))
  const reports = makeAttendanceReports({ ...source, employees }, selected, '2026-10', workspace), total = reports.summaryRows.at(-1)!
  assert.equal(total[3], hours(selected.reduce((sum, d) => sum + d.expectedSeconds, 0)))
  assert.equal(total[4], hours(selected.reduce((sum, d) => sum + d.workedSeconds, 0)))
  assert.equal(total[10], new Set(selected.filter(d => d.pending).map(d => d.employee + '|' + d.date)).size)
})
void test('exported headings match public hour labels while internal data columns and numeric values stay stable', () => {
  const reports = makeAttendanceReports(source, days, '2026-10', workspace), sheet = reports.reportSheets.find((s) => s.name === '工时表')!.rows
  const header = sheet.findIndex(row => row[0] === '工号' && row.includes('打卡记录工时(h)'))
  assert.ok(header >= 0)
  assert.ok(sheet[header].includes('认可工时(h)'))
  assert.ok(sheet[header].includes('休假合计(h)'))
  assert.deepEqual(sheet[header + 1], metricMatrix(reports.hourMetrics)[1])
  assert.ok(sheet[header].every(h => !/天数$/.test(String(h))))
  assert.ok(reports.summaryRows[0].includes('打卡确认工时小时'))
})

void test('hour view hides all day metrics in both modes while retaining original indices and day statistics', () => {
  const reports = makeAttendanceReports(source, days, '2026-10', workspace)
  const before = structuredClone(reports)
  for (const expanded of [false, true]) {
    const indices = summaryColumnIndices(reports.summaryRows[0], expanded)
    assert.ok(indices.every(i => i >= 0 && !/天数$/.test(String(reports.summaryRows[0][i]))))
    assert.deepEqual(indices.slice(0, 3), [0, 1, 2])
    assert.ok(indices.includes(11))
  }
  const expanded = summaryColumnIndices(reports.summaryRows[0], true)
  assert.ok(expanded.includes(8) && expanded.includes(9))
  assert.ok(reports.dayRows[0].includes('应出勤天数'))
  assert.ok(reports.dayRows[0].includes('待核对天数'))
  assert.deepEqual(reports, before)
})
