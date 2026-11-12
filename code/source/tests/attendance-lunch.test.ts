import test from 'node:test'
import assert from 'node:assert/strict'
import { read, utils } from 'xlsx'
import { defaultWorkspace } from '../src/domain/attendance-workbench/types.ts'
import type { AttendanceSource, Supplement } from '../src/domain/attendance-workbench/types.ts'
import { calculateWorkbench } from '../src/domain/attendance-workbench/calculate.ts'
import { halfDaySegments } from '../src/domain/attendance-workbench/day-schedule.ts'
import { plannedAttendance } from '../src/domain/attendance-workbench/calendar.ts'
import { countDay, dayCountHeaders } from '../src/domain/attendance-workbench/day-counts.ts'
import { validateRules, validateWorkspace } from '../src/domain/attendance-workbench/rules.ts'
import { bulkTemplate, inspectBulk, applyBulk } from '../src/domain/attendance-bulk.ts'
import { makeAttendanceReports } from '../src/domain/attendance-workbench/reports.ts'
import { seconds } from '../src/domain/attendance-workbench/time.ts'
import { exportTables, exportWorksheet } from '../src/domain/spreadsheet.ts'
import { createProject } from '../src/domain/project.ts'
import { upgradeReviewState } from '../src/domain/review-state.ts'
import { packProject, unpackProject } from '../src/domain/project-package.ts'

const date = '2026-10-28', month = '2026-10'
const employees = [{ id: '001', name: '合成甲', department: '测试' }, { id: '002', name: '合成乙', department: '测试' }]
function source(times = ['08:24', '11:32']): AttendanceSource {
  return { layout: 'mapped', employees, issues: [], occupiedCells: times.length,
    punches: times.map((time, i) => ({ id: 'p' + i, employee: '001', date, seconds: seconds(time), cell: 'A' + i, raw: time })) }
}
function workspace(enabled = true) {
  const w = defaultWorkspace(false)
  w.rules.lunch = { enabled, start: '12:00', end: '14:00' }
  return w
}
const note = (patch: Partial<Supplement> = {}): Supplement => ({ id: 'out', employee: '001', date,
  type: '外出', start: '14:00', end: '18:00', reason: '合成核实', confirmSchedule: true, ...patch })
const clock = () => note({ id: 'clock', type: '补卡', start: '12:00', end: '12:00' })
const day = (w = workspace(), s = source()) => calculateWorkbench(s, month, w).find((d) => d.employee === '001' && d.date === date)!
const values = (w = workspace(), s = source()) => Object.fromEntries(dayCountHeaders.map((h, i) => [h, countDay(day(w, s), w)[i]]))

void test('two-punch lunch is optional; plan is 9h without lunch and 7h with lunch', () => {
  const legacy = defaultWorkspace(false)
  assert.equal(legacy.rules.lunch, undefined)
  assert.equal(plannedAttendance(legacy.rules, month).dailySeconds, 9 * 3600)
  const w = workspace()
  assert.equal(plannedAttendance(w.rules, month).dailySeconds, 7 * 3600)
  assert.equal(plannedAttendance(w.rules, month).expectedSeconds, 154 * 3600)
  assert.equal(plannedAttendance(workspace(false).rules, month).dailySeconds, 9 * 3600)
  assert.deepEqual(halfDaySegments(w), [[seconds('09:00'), seconds('12:00')], [seconds('14:00'), seconds('18:00')]])
})

void test('a normal two-punch day subtracts lunch without requiring midday punches', () => {
  const w = workspace(), s = source(['08:24', '18:05'])
  const d = day(w, s)
  assert.equal(d.expectedSeconds, 7 * 3600)
  assert.equal(d.workedSeconds, 7 * 3600)
  assert.equal(d.pending, false)
  assert.equal(d.sessions.length, 1)
  assert.equal(values(w, s)['出勤天数'], 1)
  assert.equal(day(workspace(false), s).workedSeconds, 9 * 3600)
})

void test('reported case: verified noon punch plus afternoon business gives 3h + 4h and one attendance day', () => {
  const w = workspace(), s = source(), before = structuredClone(s)
  w.supplements = [clock(), note()]
  const d = day(w, s)
  assert.equal(d.workedSeconds, 3 * 3600)
  assert.equal(d.businessSeconds, 4 * 3600)
  assert.equal(d.recognizedSeconds, 7 * 3600)
  assert.equal(d.selected[3]!.seconds, seconds('12:00'))
  assert.equal(d.pending, false)
  assert.equal(d.sessions[0].pending, false)
  assert.equal(values(w, s)['出勤天数'], 1)
  assert.equal(values(w, s)['因公外出天数'], 0.5)
  assert.equal(values(w, s)['待确认半天数'], 0)
  assert.deepEqual(s, before)
  const other = calculateWorkbench(s, month, w).filter((d) => d.employee === '002')
  assert.deepEqual(other, calculateWorkbench(s, month, workspace()).filter((d) => d.employee === '002'))
})

void test('an outing cannot invent prior work; only verified business remains when the noon punch is missing', () => {
  const w = workspace()
  w.supplements = [note()]
  const d = day(w)
  assert.equal(d.workedSeconds, 0)
  assert.equal(d.recognizedSeconds, 4 * 3600)
  assert.equal(d.pending, true)
  assert.equal(d.earlySeconds, 0)
  assert.equal(values(w)['待确认半天数'], 1)
  delete w.supplements[0].confirmSchedule
  assert.equal(day(w).workedSeconds, 0)
})

void test('without lunch, noon punch does not falsely fill the unaccounted 12:00–14:00 duty', () => {
  const w = workspace(false)
  w.supplements = [clock(), note()]
  const d = day(w)
  assert.equal(d.expectedSeconds, 9 * 3600)
  assert.equal(d.workedSeconds, 0)
  assert.equal(d.businessSeconds, 4 * 3600)
  assert.equal(d.pending, true)
})

void test('morning leave likewise requires a real return punch rather than inventing its boundary', () => {
  const w = workspace()
  w.supplements = [note({ type: '年假', start: '09:00', end: '12:00' })]
  assert.equal(day(w, source(['18:00'])).workedSeconds, 0)
  const s = source(['14:00', '18:00']), d = day(w, s)
  assert.equal(d.workedSeconds, 4 * 3600)
  assert.equal(d.leaveSeconds, 3 * 3600)
  assert.equal(d.pending, false)
  assert.equal(values(w, s)['年假天数'], 0.5)
  assert.equal(values(w, s)['出勤天数'], 0.5)
})

void test('full-day outings exclude lunch; adjacent records never count lunch twice', () => {
  const w = workspace()
  w.supplements = [note({ start: '09:00' })]
  assert.equal(day(w, source([])).businessSeconds, 7 * 3600)
  assert.equal(day(w, source([])).pending, false)
  w.supplements = [note({ start: '09:00', end: '12:00' }), note({ id: 'pm' })]
  assert.equal(day(w, source([])).businessSeconds, 7 * 3600)
  assert.equal(values(w, source([]))['因公外出天数'], 1)
})

void test('lunch validation rejects outside, reversed, zero-duration and forged structures; four punches do not double deduct', () => {
  for (const [start, end] of [['08:00', '14:00'], ['12:00', '19:00'], ['14:00', '12:00'], ['12:00', '12:00']]) {
    const w = workspace()
    w.rules.lunch = { enabled: true, start, end }
    assert.throws(() => validateRules(w.rules), /午休/)
  }
  const bad = workspace() as unknown as { rules: { lunch: { enabled: unknown } } }
  bad.rules.lunch.enabled = 'true'
  assert.throws(() => validateWorkspace(bad), /结构/)
  const w = workspace()
  w.rules.mode = 'four'
  assert.equal(plannedAttendance(w.rules, month).dailySeconds, 7 * 3600)
  assert.equal(day(w, source(['09:00', '12:00', '14:00', '18:00'])).workedSeconds, 7 * 3600)
})

void test('unused reasons name actual windows and preserve duplicate/noon-gap explanations', () => {
  const w = workspace()
  w.supplements = [clock(), note()]
  const d = day(w)
  assert.match(d.unused.find((p) => p.punch.raw === '11:32')!.reason, /不在取卡窗口内.*06:00—11:00.*16:00—23:00/)
  const duplicate = day(workspace(), source(['09:00', '09:00', '18:00']))
  assert.match(duplicate.unused[0].reason, /相同时间重复/)
  const four = defaultWorkspace()
  const result = day(four, source(['09:00', '12:00', '12:03', '12:10', '18:00']))
  assert.match(result.unused.find((p) => p.punch.raw === '12:03')!.reason, /中午最小间隔/)
})

void test('bulk import matches manual lunch results and lunch changes reject stale templates', async () => {
  const w = workspace(), s = source(), binding = { projectId: 'synthetic', inputId: 'synthetic', month }
  const tables = await bulkTemplate(binding, s, calculateWorkbench(s, month, w), w)
  tables[1].rows = [...tables[1].rows.slice(0, 10),
    ['001', '合成甲', date, '', '', '补卡', '12:00', '12:00', '核实补卡'],
    ['001', '合成甲', date, '', '', '因公外出', '14:00', '18:00', '核实外出']]
  const bytes = exportTables(tables)
  const preview = await inspectBulk(bytes, 'synthetic.xlsx', binding, s, w)
  assert.ok(preview.rows.every((row) => row.status === '通过'))
  assert.equal(day(applyBulk(preview, w, s, false), s).recognizedSeconds, 7 * 3600)
  await assert.rejects(() => inspectBulk(bytes, 'synthetic.xlsx', binding, s, workspace(false)), /不匹配/)
})

void test('lunch persists in V4 plain and encrypted backups with source unchanged', async () => {
  const bytes = exportWorksheet([['工号', '时间'], ['001', date + ' 08:24']], '合成')
  const p = await upgradeReviewState(createProject(bytes, 'synthetic.xlsx', 'attendance'), false)
  const w = workspace()
  w.supplements = [clock(), note()]
  p.modules.attendance.workbench = w
  p.modules.attendance.config.month = month
  for (const password of [undefined, 'synthetic-password']) {
    const restored = await unpackProject(await packProject(p, password), password)
    assert.equal(restored.version, 4)
    assert.deepEqual(restored.bytes, bytes)
    assert.deepEqual(restored.modules.attendance.workbench!.rules.lunch, w.rules.lunch)
    assert.equal(day(restored.modules.attendance.workbench!).recognizedSeconds, 7 * 3600)
  }
})

void test('hour and day exports share the lunch-adjusted calculation and rule snapshot', () => {
  const w = workspace(), s = source()
  w.supplements = [clock(), note()]
  const reports = makeAttendanceReports(s, calculateWorkbench(s, month, w), month, w)
  const book = read(exportTables(reports.reportSheets), { type: 'array' })
  assert.deepEqual(book.SheetNames, ['考勤明细', '工时表', '天数统计'])
  const rows = utils.sheet_to_json(book.Sheets['天数统计'], { header: 1 })
  assert.match(JSON.stringify(rows), /lunch.*enabled/)
  assert.match(JSON.stringify(rows), /启用午休/)
  assert.equal(reports.dayRows[1][0], '001')
})
