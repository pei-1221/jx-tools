import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { read, utils } from 'xlsx'
import {
  createProject,
  versionById,
  bindVersion,
  cleanVersion,
  resultVersion,
} from '../src/domain/project.ts'
import type { DataVersion } from '../src/domain/project.ts'
import { packProject, unpackProject } from '../src/domain/project-package.ts'
import { exportTables, exportWorksheet } from '../src/domain/spreadsheet.ts'
import { readAttendanceSource } from '../src/domain/attendance-workbench/source.ts'
import { calculateWorkbench } from '../src/domain/attendance-workbench/calculate.ts'
import { defaultWorkspace } from '../src/domain/attendance-workbench/types.ts'
import type { AttendanceSource, Supplement } from '../src/domain/attendance-workbench/types.ts'
import { makeAttendanceReports } from '../src/domain/attendance-workbench/reports.ts'
import { seconds, showTime } from '../src/domain/attendance-workbench/time.ts'
import { saveSupplement, removeSupplement } from '../src/domain/attendance-workbench/records.ts'
import { validateWorkspace } from '../src/domain/attendance-workbench/rules.ts'
const mapping = {
  shape: 'punches' as const,
  employee: -1,
  date: -1,
  stamp: -1,
  arrival: -1,
  departure: -1,
}
const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/attendance-blocks.json', import.meta.url), 'utf8')
)
const data = (rows: DataVersion['rows']): DataVersion => ({
  id: 'source',
  label: 'source',
  sheetName: 'Sheet1',
  rows,
  sourceRows: rows.slice(1).map((_, i) => i + 2),
  date1904: false,
  kind: 'source',
})
const date = '2026-10-12'
const source = (times: string[], employee = '001'): AttendanceSource => ({
  layout: 'blocks',
  employees: [{ id: employee, name: '员工', department: '财务' }],
  issues: [],
  occupiedCells: times.length,
  punches: times.map((t, i) => ({
    id: String(i),
    employee,
    date,
    seconds: seconds(t),
    cell: 'A' + i,
    raw: t,
  })),
})
const day = (times: string[], w = defaultWorkspace()) =>
  calculateWorkbench(source(times), '2026-10', w).find((d) => d.date === date)!
const normal = ['09:00', '12:00', '14:00', '18:00']
const note = (patch: Partial<Supplement> = {}): Supplement => ({
  id: 'n1',
  employee: '001',
  date,
  type: '请假',
  start: '09:00',
  end: '10:00',
  reason: '已核实',
  ...patch,
})

void test('trial layout reads all 13 employee blocks and all 1364 original tokens with exact cell provenance', () => {
  const source = readAttendanceSource(data(fixture), '2026-10', mapping)
  assert.equal(source.employees.length, 13)
  assert.equal(source.punches.length, 1364)
  assert.deepEqual(source.issues, [])
  // Independently enumerate raw text tokens by row/column, not via reader helper.
  const expected: string[] = []
  for (let row = 0; row < fixture.length; row++)
    for (let col = 0; col < fixture[row].length; col++) {
      const raw = String(fixture[row][col] ?? '')
      for (const match of raw.matchAll(/\b(\d{2}):(\d{2})\b/g))
        expected.push(
          `${utils.encode_cell({ r: row, c: col })}|${+match[1] * 3600 + +match[2] * 60}`
        )
    }
  const actual = source.punches.map((p) => p.cell.split('!')[1] + '|' + p.seconds)
  assert.deepEqual(actual.sort(), expected.sort())
  assert.equal(source.punches.length, new Set(source.punches.map((p) => p.id)).size)
})
void test('month must be explicitly valid; day31 data in November produces issues and blocks calculation', () => {
  assert.throws(() => readAttendanceSource(data(fixture), '', mapping), /年月/)
  const s = readAttendanceSource(data(fixture), '2026-11', mapping)
  assert.equal(s.issues.length, 30)
  assert.throws(() => calculateWorkbench(s, '2026-11', defaultWorkspace()), /导入存在/)
})
void test('malformed cells are not partially read and conflicting employee IDs are rejected', () => {
  const rows = [
    ['工号：', 'A', '姓名：', '甲'],
    [1, 2],
    ['09:00\n25:01', null],
    ['工号：', 'A', '姓名：', '乙'],
    [1, 2],
    ['12:00', null],
  ]
  const s = readAttendanceSource(data(rows), '2026-10', mapping)
  assert.equal(s.issues.length, 2)
  assert.equal(s.punches.length, 1)
})
void test('all repeat presses are retained; four nodes are selected by configured windows and inclusive gap', () => {
  const times = ['09:01', '08:42', '12:00', '12:03', '12:10', '12:15', '18:00', '18:12', '18:12']
  const d = day(times)
  assert.equal(d.punches.length, 9)
  assert.equal(d.unused.length, 5)
  assert.deepEqual(
    d.selected.map((p) => p && showTime(p.seconds)),
    ['08:42:00', '12:00:00', '12:10:00', '18:12:00']
  )
  assert.equal(d.workedSeconds, 7 * 3600)
  assert.equal(d.pending, false)
})
void test('noon anchor is first card, not scheduled noon; first card at inclusive gap is used', () => {
  const d = day(['08:30', '12:02', '12:05', '12:11', '12:13', '18:20'])
  assert.equal(showTime(d.selected[2]!.seconds), '12:13:00')
})
void test('noon cannot steal evening card; complete morning segment survives missing afternoon', () => {
  const missingBoth = day(['08:30', '18:30'])
  assert.equal(missingBoth.selected[1], null)
  assert.equal(missingBoth.selected[2], null)
  assert.equal(showTime(missingBoth.selected[3]!.seconds), '18:30:00')
  assert.equal(missingBoth.workedSeconds, 0)
  const partial = day(['09:00', '12:00', '12:03', '18:00'])
  assert.equal(partial.workedSeconds, 3 * 3600)
  assert.equal(partial.pending, true)
})
void test('only a single punch cannot fill two nodes or generate worked hours', () => {
  const d = day(['12:00'])
  assert.equal(d.workedSeconds, 0)
  assert.equal(d.pending, true)
  const w = defaultWorkspace(false)
  w.rules.points[0].to = '14:00'
  w.rules.points[3].from = '12:00'
  const conflict = day(['13:00'], w)
  assert.equal(conflict.workedSeconds, 0)
  assert.ok(conflict.issues.some((x) => x.includes('冲突')))
})
void test('no-card workers remain on every month day, not automatically absent', () => {
  const d = day([])
  assert.equal(d.pending, true)
  assert.ok(d.statuses.includes('缺卡'))
  assert.ok(!d.statuses.includes('旷工'))
  assert.equal(calculateWorkbench(source([]), '2026-10', defaultWorkspace()).length, 31)
})
void test('rest day with cards needs manual audit and is not automatically worked or overtime', () => {
  const w = defaultWorkspace()
  w.rules.restDates = [date]
  let d = day(normal, w)
  assert.equal(d.rest, true)
  assert.equal(d.pending, true)
  assert.equal(d.workedSeconds, 0)
  assert.equal(d.overtimeSeconds, 0)
  w.supplements = [note({ type: '休息日确认', start: '00:00', end: '23:59:59' })]
  d = day(normal, w)
  assert.equal(d.pending, false)
  assert.equal(d.workedSeconds, 0)
  assert.equal(d.overtimeSeconds, 0)
})
void test('grace changes status only; after threshold scheduled and excess minutes are selectable independently', () => {
  const w = defaultWorkspace()
  w.rules.graceMinutes = 5
  let d = day(['09:03', '12:00', '14:00', '18:00'], w)
  assert.equal(d.lateSeconds, 0)
  assert.equal(d.workedSeconds, 7 * 3600 - 180)
  d = day(['09:08', '12:00', '14:00', '17:52'], w)
  assert.equal(d.lateSeconds, 480)
  assert.equal(d.earlySeconds, 480)
  w.rules.lateMode = 'excess'
  d = day(['09:08', '12:00', '14:00', '17:52'], w)
  assert.equal(d.lateSeconds, 180)
  assert.equal(d.earlySeconds, 480)
})
void test('all-day and partial leave retain original expected hours and do not inflate worked hours', () => {
  const w = defaultWorkspace()
  w.supplements = [note({ start: '09:00', end: '11:00' })]
  let d = day(['11:00', '12:00', '14:00', '18:00'], w)
  assert.equal(d.expectedSeconds, 7 * 3600)
  assert.equal(d.leaveSeconds, 2 * 3600)
  assert.equal(d.workedSeconds, 5 * 3600)
  assert.equal(d.lateSeconds, 0)
  assert.equal(d.pending, false)
  w.supplements = [note({ start: '00:00', end: '23:59:59' })]
  d = day([], w)
  assert.equal(d.leaveSeconds, 7 * 3600)
  assert.equal(d.workedSeconds, 0)
  assert.equal(d.pending, false)
})
void test('a fully excused morning does not consume the only afternoon arrival card', () => {
  const w = defaultWorkspace()
  w.supplements = [note({ start: '09:00', end: '12:00' })]
  const d = day(['13:55', '18:00'], w)
  assert.equal(d.selected[1], null)
  assert.equal(showTime(d.selected[2]!.seconds), '13:55:00')
  assert.equal(d.workedSeconds, 4 * 3600)
  assert.equal(d.pending, false)
})
void test('interior leave is deducted once and does not excuse unrelated missing punches', () => {
  const w = defaultWorkspace()
  w.supplements = [note({ start: '10:00', end: '11:00' })]
  const d = day(normal, w)
  assert.equal(d.workedSeconds, 6 * 3600)
  assert.equal(d.leaveSeconds, 3600)
  assert.equal(day(['09:00', '14:00', '18:00'], w).pending, true)
})
void test('supplement edits and deletes preserve history, reject overlaps, and change computed results', () => {
  let w = defaultWorkspace()
  const s = source(['09:00', '12:00', '18:00'])
  w = saveSupplement(
    w,
    note({ type: '补卡', start: '14:00', end: '14:00' }),
    s.employees,
    '2026-10'
  )
  assert.equal(calculateWorkbench(s, '2026-10', w).find((d) => d.date === date)!.pending, false)
  w = saveSupplement(
    w,
    { ...w.supplements[0], start: '14:08', end: '14:08' },
    s.employees,
    '2026-10'
  )
  assert.equal(w.journal.length, 2)
  assert.equal(w.journal[1].before!.start, '14:00')
  assert.throws(() => removeSupplement(w, 'n1', ''), /原因/)
  w = removeSupplement(w, 'n1', '原补卡有误')
  assert.equal(w.journal.length, 3)
  assert.equal(w.supplements.length, 0)
  w = saveSupplement(w, note(), s.employees, '2026-10')
  assert.throws(
    () =>
      saveSupplement(w, note({ id: 'n2', start: '09:30', end: '10:30' }), s.employees, '2026-10'),
    /重叠/
  )
  assert.throws(
    () => saveSupplement(w, note({ id: 'n3', employee: 'missing' }), s.employees, '2026-10'),
    /员工/
  )
})
void test('overtime requires manual registration and actual bracketing evidence, separate from shift hours', () => {
  const w = defaultWorkspace()
  let d = day([...normal, '20:00', '22:00'], w)
  assert.equal(d.workedSeconds, 7 * 3600)
  assert.equal(d.overtimeSeconds, 0)
  w.supplements = [note({ type: '加班', start: '20:00', end: '22:00' })]
  d = day([...normal, '20:00', '22:00'], w)
  assert.equal(d.overtimeSeconds, 2 * 3600)
  assert.equal(d.workedSeconds, 7 * 3600)
  d = day(normal, w)
  assert.equal(d.overtimeSeconds, 0)
  assert.equal(d.pending, true)
})
void test('XLSX worksheets include existing symbols, provenance, rules, unresolved status and record history', () => {
  const s = source(['09:00', '12:00', '12:03', '18:00']),
    w = defaultWorkspace(),
    results = calculateWorkbench(s, '2026-10', w)
  w.symbols.正常 = '√'
  const reports = makeAttendanceReports(s, results, '2026-10', w)
  assert.equal(reports.draft, true)
  const wb = read(exportTables(reports.reportSheets), { type: 'array' })
  assert.deepEqual(wb.SheetNames, ['考勤明细', '工时表', '天数统计'])
  const rows = utils.sheet_to_json(wb.Sheets['工时表'], { header: 1 })
  const text = JSON.stringify(rows)
  assert.ok(text.includes('汇总未完整'))
  assert.ok(text.includes('规则快照'))
  assert.ok(text.includes('A0'))
  assert.ok(text.includes('补充记录修改历史'))
  assert.ok(
    JSON.stringify(utils.sheet_to_json(wb.Sheets['考勤明细'], { header: 1 })).includes('√ = 正常')
  )
  assert.equal(reports.summaryRows[1][4], 3)
  assert.equal(reports.summaryRows.at(-1)![4], 3)
})
void test('seconds accumulate before rounding monthly hours; duplicate presses never double hours', () => {
  const s = source(['09:00:01', '12:00', '14:00', '18:00'])
  s.punches.push(...s.punches.map((p) => ({ ...p, id: p.id + 'copy' })))
  const w = defaultWorkspace(),
    results = calculateWorkbench(s, '2026-10', w)
  assert.equal(results.find((d) => d.date === date)!.workedSeconds, 7 * 3600 - 1)
  const reports = makeAttendanceReports(s, results, '2026-10', w)
  assert.equal(reports.summaryRows[1][4], 7)
})
void test('plain/encrypted project roundtrip preserves rules, symbols, supplements, journal and results', async () => {
  const bytes = exportWorksheet(fixture, 'Sheet1')
  let p = createProject(bytes, 'trial.xlsx', 'attendance'),
    w = defaultWorkspace()
  const original = versionById(p, p.modules.attendance.inputId),
    s = readAttendanceSource(original, '2026-10', mapping)
  w = saveSupplement(w, { ...note(), employee: s.employees[0].id }, s.employees, '2026-10')
  const reports = makeAttendanceReports(s, calculateWorkbench(s, '2026-10', w), '2026-10', w)
  const detail = resultVersion(
    original,
    'attendance-detail',
    reports.detailRows,
    'attendance',
    w,
    '验收'
  )
  const summary = resultVersion(
    original,
    'attendance-summary',
    reports.summaryRows,
    'attendance',
    w,
    '验收'
  )
  p = {
    ...p,
    versions: [...p.versions, detail, summary],
    modules: {
      ...p.modules,
      attendance: {
        ...p.modules.attendance,
        workbench: w,
        calculated: true,
        detailId: detail.id,
        summaryId: summary.id,
        config: { ...p.modules.attendance.config, month: '2026-10' },
      },
    },
  }
  for (const password of [undefined, 'test-password'])
    assert.deepEqual(await unpackProject(await packProject(p, password), password), p)
  const cleaned = cleanVersion(original, { trimColumn: -1, deduplicate: false }, [], '保留考勤记录')
  p = { ...p, versions: [...p.versions, cleaned] }
  const bound = bindVersion(p, 'attendance', cleaned.id)
  assert.deepEqual(bound.modules.attendance.workbench, w)
  assert.equal(bound.modules.attendance.calculated, false)
})
void test('unsupported windows, malformed workspace and invalid symbol settings are rejected', () => {
  const w = defaultWorkspace()
  w.rules.noonTo = '19:00'
  assert.throws(() => day(normal, w), /中午窗口/)
  const malformed = defaultWorkspace()
  malformed.symbols.正常 = ''
  assert.throws(() => validateWorkspace(malformed), /符号/)
  assert.throws(
    () => day(normal, { ...defaultWorkspace(), supplements: [note({ date: '2026-10-32' })] }),
    /日期/
  )
})
void test('leave covering morning end frees afternoon card but cannot invent the missing morning departure', () => {
  const w = defaultWorkspace()
  w.supplements = [note({ start: '11:00', end: '12:00' })]
  const d = day(['09:00', '13:55', '18:00'], w)
  assert.equal(d.selected[1], null)
  assert.equal(showTime(d.selected[2]!.seconds), '13:55:00')
  assert.equal(d.workedSeconds, 4 * 3600)
  assert.equal(d.leaveSeconds, 3600)
  assert.equal(d.pending, true)
  const verified = day(['09:00', '11:00', '13:55', '18:00'], w)
  assert.equal(verified.workedSeconds, 6 * 3600)
  assert.equal(verified.pending, false)
})
void test('changing the shared midday window does not depend on hidden legacy per-node windows', () => {
  const w = defaultWorkspace()
  w.rules.points[2].scheduled = '15:00'
  w.rules.noonTo = '15:30'
  const d = day(['09:00', '12:00', '14:45', '18:00'], w)
  assert.equal(d.pending, false)
  assert.equal(d.workedSeconds, 6 * 3600)
})
void test('other-month supplements are retained in project but do not affect the current month', () => {
  const w = defaultWorkspace()
  w.supplements = [note({ date: '2026-09-12', employee: 'old-month-worker' })]
  const d = day(normal, w)
  assert.equal(d.pending, false)
  assert.equal(d.workedSeconds, 7 * 3600)
  assert.throws(
    () => saveSupplement(w, note({ date: '2026-09-12' }), source(normal).employees, '2026-10'),
    /月份/
  )
})
